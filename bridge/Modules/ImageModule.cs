using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using FM.UI;
using Il2CppInterop.Runtime;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;
using UnityEngine.ResourceManagement.ResourceLocations;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        private const int ImageCacheMaxEntries = 256;
        private const int ImageCacheMaxTotalBytes = 12 * 1024 * 1024;
        private const int ImageMaxSingleFileBytes = 4 * 1024 * 1024;
        private const int ImageMissTtlMs = 60_000;
        private const int ImageMissMaxEntries = 4096;
        private const int ImageMainThreadTimeoutMs = 2500;
        private const int ImageMaxEncodedDimension = 512;
        private const int GraphicsScanMaxDepth = 8;
        private const int GraphicsScanMaxConfigFiles = 4000;
        private const int GraphicsScanMaxDirectFiles = 120_000;

        private sealed class CachedImageEntry
        {
            public byte[] Bytes;
            public string ContentType;
        }

        private readonly struct DirScanItem
        {
            public readonly string Dir;
            public readonly int Depth;

            public DirScanItem(string dir, int depth)
            {
                Dir = dir;
                Depth = depth;
            }
        }

        private readonly struct FolderKindSpec
        {
            public readonly string RelPath;
            public readonly string Kind;
            public readonly int Priority;

            public FolderKindSpec(string relPath, string kind, int priority)
            {
                RelPath = relPath;
                Kind = kind;
                Priority = priority;
            }
        }

        private readonly ConcurrentDictionary<string, CachedImageEntry> _imageCache =
            new ConcurrentDictionary<string, CachedImageEntry>(StringComparer.Ordinal);
        private readonly object _imageCacheLruLock = new object();
        private readonly LinkedList<string> _imageCacheLru = new LinkedList<string>();
        private readonly Dictionary<string, LinkedListNode<string>> _imageCacheLruNodes =
            new Dictionary<string, LinkedListNode<string>>(StringComparer.Ordinal);
        private int _imageCacheTotalBytes = 0;

        private readonly ConcurrentDictionary<string, long> _imageMissCache =
            new ConcurrentDictionary<string, long>(StringComparer.Ordinal);

        private readonly object _graphicsIndexLock = new object();
        private volatile bool _graphicsIndexInitialized = false;
        private readonly ConcurrentDictionary<string, string> _graphicsIndex =
            new ConcurrentDictionary<string, string>(StringComparer.Ordinal);
        private string _graphicsRoot = "";
        private int _indexedFaces = 0;
        private int _indexedLogos = 0;
        private int _indexedKits = 0;
        private int _indexedFlags = 0;

        private static readonly Regex RxRecordTag = new Regex(
            @"<record\b[^>]*>",
            RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.Compiled);

        private static readonly Regex RxFromAttr = new Regex(
            @"\bfrom\s*=\s*(?:""([^""]+)""|'([^']+)')",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToAttr = new Regex(
            @"\bto\s*=\s*(?:""([^""]+)""|'([^']+)')",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToPerson = new Regex(
            @"graphics/pictures/person/(?:r-)?(\d+)/portrait(?:/|\b)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToClubLogo = new Regex(
            @"graphics/pictures/club/(\d+)/logo(?:/|\b)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToClubIcon = new Regex(
            @"graphics/pictures/club/(\d+)/icon(?:/|\b)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToNation = new Regex(
            @"graphics/pictures/nation/(\d+)/(?:flag|logo|icon)(?:/|\b)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToKit = new Regex(
            @"graphics/pictures/(?:team|club)/(\d+)/kits/(home|away|third|\d+)(?:/|\b)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxToKitAlt = new Regex(
            @"graphics/pictures/kits/[^""']*?/(\d+)(?:/|\b)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex RxNumericFileStem = new Regex(
            @"^(?:r-)?(\d+)$",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private bool TryHandleImageRequest(HttpListenerContext ctx, string path, NameValueCollection qs)
        {
            if (string.IsNullOrEmpty(path)) return false;

            if (path == "/api/image/status")
            {
                EnsureImageCorsHeaders(ctx);
                string statusJson = BuildImageStatusJson();
                WriteJsonResponse(ctx.Response, statusJson);
                return true;
            }

            if (path != "/api/image") return false;

            EnsureImageCorsHeaders(ctx);

            string uidRaw = (qs?["uid"] ?? "").Trim();
            string kind = NormalizeImageKind(qs?["kind"]);
            string refKey = (qs?["refKey"] ?? "").Trim();

            if (!int.TryParse(uidRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out int uid) || uid <= 0)
            {
                WriteImageNotFound(ctx.Response, "Invalid or missing uid");
                return true;
            }

            string cacheKey = BuildImageCacheKey(kind, uid);

            // Fast path 1: Bounded memory PNG cache (< 1ms)
            if (TryGetCachedImage(cacheKey, out var cachedEntry))
            {
                WriteBinaryImageResponse(ctx.Response, cachedEntry.Bytes, cachedEntry.ContentType);
                return true;
            }

            // Fast path 2: Negative miss cache (60s TTL)
            if (IsImageMissCached(cacheKey))
            {
                WriteImageNotFound(ctx.Response, "Image not found");
                return true;
            }

            // Source 1: Custom FM graphics packs (off-main-thread, fastest)
            EnsureGraphicsPackIndexed();
            if (TryReadFromGraphicsPack(kind, uid, out byte[] packBytes, out string packContentType))
            {
                StoreCachedImage(cacheKey, packBytes, packContentType);
                WriteBinaryImageResponse(ctx.Response, packBytes, packContentType);
                return true;
            }

            // Source 2: Live in-game Unity Texture2D / Addressables (main thread, 2500ms timeout)
            byte[] gamePngBytes = TryResolveInGameImageBytes(uid, kind, refKey);
            if (gamePngBytes != null && gamePngBytes.Length > 0)
            {
                StoreCachedImage(cacheKey, gamePngBytes, "image/png");
                WriteBinaryImageResponse(ctx.Response, gamePngBytes, "image/png");
                return true;
            }

            // Cache negative miss for 60s and return clean 404
            RememberImageMiss(cacheKey);
            WriteImageNotFound(ctx.Response, "Image not found");
            return true;
        }

        private void HandleImageStatus(Action<string> onDone)
        {
            if (onDone == null) return;
            try
            {
                onDone(BuildImageStatusJson());
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        private string BuildImageStatusJson()
        {
            EnsureGraphicsPackIndexed();
            int totalIndexed = _indexedFaces + _indexedLogos + _indexedKits + _indexedFlags;
            bool detected = !string.IsNullOrEmpty(_graphicsRoot) && totalIndexed > 0;
            int logosAndFlags = _indexedLogos + _indexedFlags;

            var sb = new StringBuilder(256);
            sb.Append("{\"ok\":true");
            sb.Append(",\"graphicsPackDetected\":").Append(detected ? "true" : "false");
            sb.Append(",\"graphicsRoot\":").Append(MiniJson.Esc(_graphicsRoot ?? ""));
            sb.Append(",\"indexedFaces\":").Append(MiniJson.Num(_indexedFaces));
            sb.Append(",\"indexedLogos\":").Append(MiniJson.Num(logosAndFlags));
            sb.Append(",\"indexedKits\":").Append(MiniJson.Num(_indexedKits));
            sb.Append(",\"cachedImages\":").Append(MiniJson.Num(_imageCache.Count));
            sb.Append('}');
            return sb.ToString();
        }

        private static string NormalizeImageKind(string raw)
        {
            string k = (raw ?? "").Trim().ToLowerInvariant();
            switch (k)
            {
                case "club":
                case "team":
                case "logo":
                    return "club";
                case "nation":
                case "country":
                case "flag":
                    return "nation";
                case "kit":
                case "kits":
                case "shirt":
                    return "kit";
                default:
                    return "person";
            }
        }

        private static string BuildImageCacheKey(string kind, int uid)
        {
            return kind + ":" + uid.ToString(CultureInfo.InvariantCulture);
        }

        private static void EnsureImageCorsHeaders(HttpListenerContext ctx)
        {
            if (ctx == null || ctx.Response == null || ctx.Request == null) return;
            if (!string.IsNullOrEmpty(ctx.Response.Headers["Access-Control-Allow-Origin"])) return;

            string origin = ctx.Request.Headers["Origin"];
            if (CorsHelper.IsAllowedOrigin(origin))
            {
                ctx.Response.Headers.Add("Access-Control-Allow-Origin", origin);
                ctx.Response.Headers.Add("Vary", "Origin");
                ctx.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
                ctx.Response.Headers.Add("Access-Control-Allow-Private-Network", "true");
            }
        }

        private static void WriteBinaryImageResponse(HttpListenerResponse resp, byte[] bytes, string contentType)
        {
            resp.StatusCode = 200;
            resp.ContentType = string.IsNullOrEmpty(contentType) ? "image/png" : contentType;
            resp.Headers["Cache-Control"] = "public, max-age=86400";
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
        }

        private static void WriteImageNotFound(HttpListenerResponse resp, string message)
        {
            string json = $"{{\"ok\":false,\"error\":{MiniJson.Esc(message ?? "Image not found")}}}";
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            resp.StatusCode = 404;
            resp.ContentType = "application/json; charset=utf-8";
            resp.Headers["Cache-Control"] = "public, max-age=60";
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
        }

        private bool TryGetCachedImage(string key, out CachedImageEntry entry)
        {
            if (_imageCache.TryGetValue(key, out entry) && entry != null && entry.Bytes != null && entry.Bytes.Length > 0)
            {
                lock (_imageCacheLruLock)
                {
                    if (_imageCacheLruNodes.TryGetValue(key, out var node))
                    {
                        _imageCacheLru.Remove(node);
                        _imageCacheLru.AddFirst(node);
                    }
                }
                return true;
            }
            entry = null;
            return false;
        }

        private void StoreCachedImage(string key, byte[] bytes, string contentType)
        {
            if (string.IsNullOrEmpty(key) || bytes == null || bytes.Length == 0) return;
            if (bytes.Length > ImageMaxSingleFileBytes) return;

            var entry = new CachedImageEntry
            {
                Bytes = bytes,
                ContentType = string.IsNullOrEmpty(contentType) ? "image/png" : contentType
            };

            lock (_imageCacheLruLock)
            {
                if (_imageCache.TryGetValue(key, out var existing) && existing != null && existing.Bytes != null)
                {
                    _imageCacheTotalBytes -= existing.Bytes.Length;
                }

                _imageCache[key] = entry;
                _imageCacheTotalBytes += bytes.Length;

                if (_imageCacheLruNodes.TryGetValue(key, out var existingNode))
                {
                    _imageCacheLru.Remove(existingNode);
                    _imageCacheLru.AddFirst(existingNode);
                }
                else
                {
                    var node = _imageCacheLru.AddFirst(key);
                    _imageCacheLruNodes[key] = node;
                }

                while (_imageCacheLru.Count > ImageCacheMaxEntries || _imageCacheTotalBytes > ImageCacheMaxTotalBytes)
                {
                    var last = _imageCacheLru.Last;
                    if (last == null) break;
                    string evictKey = last.Value;
                    _imageCacheLru.RemoveLast();
                    _imageCacheLruNodes.Remove(evictKey);
                    if (_imageCache.TryRemove(evictKey, out var evicted) && evicted != null && evicted.Bytes != null)
                    {
                        _imageCacheTotalBytes -= evicted.Bytes.Length;
                    }
                }

                if (_imageCacheTotalBytes < 0) _imageCacheTotalBytes = 0;
            }

            _imageMissCache.TryRemove(key, out _);
        }

        private bool IsImageMissCached(string key)
        {
            if (!_imageMissCache.TryGetValue(key, out long expiresAt)) return false;
            long now = Environment.TickCount64;
            if (now < expiresAt) return true;
            _imageMissCache.TryRemove(key, out _);
            return false;
        }

        private void RememberImageMiss(string key)
        {
            long now = Environment.TickCount64;
            if (_imageMissCache.Count >= ImageMissMaxEntries)
            {
                foreach (var kv in _imageMissCache)
                {
                    if (kv.Value <= now)
                    {
                        _imageMissCache.TryRemove(kv.Key, out _);
                    }
                }
                if (_imageMissCache.Count >= ImageMissMaxEntries)
                {
                    _imageMissCache.Clear();
                }
            }
            _imageMissCache[key] = now + ImageMissTtlMs;
        }

        // =========================================================================
        // SOURCE 1: Custom FM Graphics Packs (config.xml + standard subfolders)
        // =========================================================================

        private void EnsureGraphicsPackIndexed()
        {
            if (_graphicsIndexInitialized) return;

            lock (_graphicsIndexLock)
            {
                if (_graphicsIndexInitialized) return;
                try
                {
                    ScanGraphicsPacksLocked();
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("ImageModule graphics scan warning: " + ex.Message);
                }
                finally
                {
                    _graphicsIndexInitialized = true;
                }
            }
        }

        private void ScanGraphicsPacksLocked()
        {
            string docs = "";
            try { docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) ?? ""; } catch { }
            if (string.IsNullOrEmpty(docs)) return;

            string siRoot = Path.Combine(docs, "Sports Interactive");
            if (!Directory.Exists(siRoot)) return;

            string[] folderCandidates = new[]
            {
                Path.Combine(siRoot, "Football Manager 27", "graphics"),
                Path.Combine(siRoot, "Football Manager 2027", "graphics"),
                Path.Combine(siRoot, "Football Manager 26", "graphics"),
                Path.Combine(siRoot, "Football Manager 2026", "graphics"),
                Path.Combine(siRoot, "Football Manager 24", "graphics"),
                Path.Combine(siRoot, "Football Manager 2024", "graphics")
            };

            var priorities = new Dictionary<string, int>(StringComparer.Ordinal);
            int configBudget = GraphicsScanMaxConfigFiles;
            int directFileBudget = GraphicsScanMaxDirectFiles;

            for (int r = 0; r < folderCandidates.Length; r++)
            {
                string root = folderCandidates[r];
                if (!Directory.Exists(root)) continue;

                if (string.IsNullOrEmpty(_graphicsRoot))
                {
                    _graphicsRoot = root;
                }

                // Earlier FM versions get slightly higher root bonus so FM27 overrides FM26 overrides FM24
                int rootBonus = (folderCandidates.Length - r) * 10;

                // 1) Recursively index all config.xml files
                ScanConfigXmlTree(root, rootBonus, priorities, ref configBudget);

                // 2) Fallback: direct <uid>.png files in standard subfolders
                ScanDirectGraphicsSubfolders(root, rootBonus, priorities, ref directFileBudget);
            }

            int faces = 0, logos = 0, kits = 0, flags = 0;
            foreach (var kv in _graphicsIndex)
            {
                if (kv.Key.StartsWith("person:", StringComparison.Ordinal)) faces++;
                else if (kv.Key.StartsWith("club:", StringComparison.Ordinal)) logos++;
                else if (kv.Key.StartsWith("kit:", StringComparison.Ordinal)) kits++;
                else if (kv.Key.StartsWith("nation:", StringComparison.Ordinal)) flags++;
            }

            _indexedFaces = faces;
            _indexedLogos = logos;
            _indexedKits = kits;
            _indexedFlags = flags;

            if (faces + logos + kits + flags > 0)
            {
                Plugin.WriteLog($"ImageModule indexed graphics pack ({_graphicsRoot}): faces={faces}, logos={logos}, flags={flags}, kits={kits}");
            }
        }

        private void ScanConfigXmlTree(
            string rootDir,
            int rootBonus,
            Dictionary<string, int> priorities,
            ref int configBudget)
        {
            var stack = new Stack<DirScanItem>();
            stack.Push(new DirScanItem(rootDir, 0));

            while (stack.Count > 0 && configBudget > 0)
            {
                var current = stack.Pop();
                string dir = current.Dir;
                int depth = current.Depth;

                string cfgPath = Path.Combine(dir, "config.xml");
                if (File.Exists(cfgPath))
                {
                    configBudget--;
                    ParseConfigXmlFile(cfgPath, dir, rootBonus, priorities);
                }

                if (depth >= GraphicsScanMaxDepth) continue;

                try
                {
                    foreach (string sub in Directory.EnumerateDirectories(dir))
                    {
                        stack.Push(new DirScanItem(sub, depth + 1));
                    }
                }
                catch { }
            }
        }

        private void ParseConfigXmlFile(
            string cfgPath,
            string baseDir,
            int rootBonus,
            Dictionary<string, int> priorities)
        {
            string content;
            try
            {
                var fi = new FileInfo(cfgPath);
                if (fi.Length <= 0 || fi.Length > 32 * 1024 * 1024) return;
                content = File.ReadAllText(cfgPath);
            }
            catch
            {
                return;
            }

            if (string.IsNullOrEmpty(content)) return;

            var matches = RxRecordTag.Matches(content);
            for (int i = 0; i < matches.Count; i++)
            {
                string tag = matches[i].Value;
                var fromMatch = RxFromAttr.Match(tag);
                if (!fromMatch.Success) continue;
                var toMatch = RxToAttr.Match(tag);
                if (!toMatch.Success) continue;

                string fromVal = (fromMatch.Groups[1].Success ? fromMatch.Groups[1].Value : fromMatch.Groups[2].Value).Trim();
                string toVal = (toMatch.Groups[1].Success ? toMatch.Groups[1].Value : toMatch.Groups[2].Value).Trim();
                if (string.IsNullOrEmpty(fromVal) || string.IsNullOrEmpty(toVal)) continue;

                if (!TryClassifyConfigTarget(toVal, out string kind, out int uid, out int matchPriority))
                {
                    continue;
                }

                string resolvedPath = ResolveImageFileCandidate(baseDir, fromVal);
                if (string.IsNullOrEmpty(resolvedPath)) continue;

                string key = BuildImageCacheKey(kind, uid);
                int totalPriority = rootBonus + matchPriority;

                if (!priorities.TryGetValue(key, out int existingPriority) || totalPriority > existingPriority)
                {
                    priorities[key] = totalPriority;
                    _graphicsIndex[key] = resolvedPath;
                }
            }
        }

        private static bool TryClassifyConfigTarget(string toVal, out string kind, out int uid, out int priority)
        {
            kind = null;
            uid = 0;
            priority = 0;

            var mPerson = RxToPerson.Match(toVal);
            if (mPerson.Success && int.TryParse(mPerson.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out uid) && uid > 0)
            {
                kind = "person";
                priority = 5;
                return true;
            }

            var mClubLogo = RxToClubLogo.Match(toVal);
            if (mClubLogo.Success && int.TryParse(mClubLogo.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out uid) && uid > 0)
            {
                kind = "club";
                priority = 6; // Prefer full logo over small icon
                return true;
            }

            var mClubIcon = RxToClubIcon.Match(toVal);
            if (mClubIcon.Success && int.TryParse(mClubIcon.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out uid) && uid > 0)
            {
                kind = "club";
                priority = 3;
                return true;
            }

            var mNation = RxToNation.Match(toVal);
            if (mNation.Success && int.TryParse(mNation.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out uid) && uid > 0)
            {
                kind = "nation";
                priority = toVal.IndexOf("/flag", StringComparison.OrdinalIgnoreCase) >= 0 ? 5 : 4;
                return true;
            }

            var mKit = RxToKit.Match(toVal);
            if (mKit.Success && int.TryParse(mKit.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out uid) && uid > 0)
            {
                kind = "kit";
                string variant = mKit.Groups[2].Value;
                priority = string.Equals(variant, "home", StringComparison.OrdinalIgnoreCase) || variant == "1" ? 6 : 3;
                return true;
            }

            var mKitAlt = RxToKitAlt.Match(toVal);
            if (mKitAlt.Success && int.TryParse(mKitAlt.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out uid) && uid > 0)
            {
                kind = "kit";
                priority = 4;
                return true;
            }

            return false;
        }

        private static string ResolveImageFileCandidate(string baseDir, string fromVal)
        {
            if (string.IsNullOrEmpty(baseDir) || string.IsNullOrEmpty(fromVal)) return null;

            string rel = fromVal.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar, '.');
            if (string.IsNullOrEmpty(rel)) return null;
            if (rel.IndexOf("..", StringComparison.Ordinal) >= 0) return null;

            string basePath;
            try { basePath = Path.Combine(baseDir, rel); }
            catch { return null; }

            if (HasSupportedImageExtension(basePath) && File.Exists(basePath))
            {
                return basePath;
            }

            string png = basePath + ".png";
            if (File.Exists(png)) return png;

            string jpg = basePath + ".jpg";
            if (File.Exists(jpg)) return jpg;

            string jpeg = basePath + ".jpeg";
            if (File.Exists(jpeg)) return jpeg;

            string webp = basePath + ".webp";
            if (File.Exists(webp)) return webp;

            return null;
        }

        private static bool HasSupportedImageExtension(string path)
        {
            string ext = Path.GetExtension(path);
            return string.Equals(ext, ".png", StringComparison.OrdinalIgnoreCase)
                || string.Equals(ext, ".jpg", StringComparison.OrdinalIgnoreCase)
                || string.Equals(ext, ".jpeg", StringComparison.OrdinalIgnoreCase)
                || string.Equals(ext, ".webp", StringComparison.OrdinalIgnoreCase);
        }

        private void ScanDirectGraphicsSubfolders(
            string rootDir,
            int rootBonus,
            Dictionary<string, int> priorities,
            ref int fileBudget)
        {
            var folderKinds = new FolderKindSpec[]
            {
                new FolderKindSpec("faces", "person", 2),
                new FolderKindSpec(Path.Combine("pictures", "players"), "person", 2),
                new FolderKindSpec(Path.Combine("pictures", "person"), "person", 2),
                new FolderKindSpec("portraits", "person", 2),
                new FolderKindSpec("logos", "club", 2),
                new FolderKindSpec(Path.Combine("logos", "clubs"), "club", 2),
                new FolderKindSpec(Path.Combine("logos", "normal"), "club", 2),
                new FolderKindSpec(Path.Combine("logos", "clubs", "normal"), "club", 2),
                new FolderKindSpec(Path.Combine("logos", "small"), "club", 1),
                new FolderKindSpec(Path.Combine("pictures", "logos"), "club", 2),
                new FolderKindSpec(Path.Combine("pictures", "clubs"), "club", 2),
                new FolderKindSpec("flags", "nation", 2),
                new FolderKindSpec(Path.Combine("logos", "nations"), "nation", 2),
                new FolderKindSpec(Path.Combine("logos", "flags"), "nation", 2),
                new FolderKindSpec(Path.Combine("pictures", "flags"), "nation", 2),
                new FolderKindSpec("kits", "kit", 2),
                new FolderKindSpec(Path.Combine("pictures", "kits"), "kit", 2)
            };

            for (int i = 0; i < folderKinds.Length && fileBudget > 0; i++)
            {
                string dir = Path.Combine(rootDir, folderKinds[i].RelPath);
                if (!Directory.Exists(dir)) continue;

                IndexDirectPngDirectory(
                    dir,
                    folderKinds[i].Kind,
                    rootBonus + folderKinds[i].Priority,
                    priorities,
                    ref fileBudget,
                    0);
            }
        }

        private void IndexDirectPngDirectory(
            string dir,
            string kind,
            int totalPriority,
            Dictionary<string, int> priorities,
            ref int fileBudget,
            int depth)
        {
            if (fileBudget <= 0 || depth > 3) return;

            try
            {
                foreach (string file in Directory.EnumerateFiles(dir, "*.png"))
                {
                    if (fileBudget <= 0) return;
                    fileBudget--;

                    string stem = Path.GetFileNameWithoutExtension(file);
                    if (string.IsNullOrEmpty(stem)) continue;

                    var m = RxNumericFileStem.Match(stem);
                    if (!m.Success) continue;

                    if (!int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int uid) || uid <= 0)
                    {
                        continue;
                    }

                    string key = BuildImageCacheKey(kind, uid);
                    if (!priorities.TryGetValue(key, out int existingPriority) || totalPriority > existingPriority)
                    {
                        priorities[key] = totalPriority;
                        _graphicsIndex[key] = file;
                    }
                }
            }
            catch { }

            if (depth >= 3 || fileBudget <= 0) return;

            try
            {
                foreach (string sub in Directory.EnumerateDirectories(dir))
                {
                    if (fileBudget <= 0) return;
                    IndexDirectPngDirectory(sub, kind, totalPriority, priorities, ref fileBudget, depth + 1);
                }
            }
            catch { }
        }

        private bool TryReadFromGraphicsPack(string kind, int uid, out byte[] bytes, out string contentType)
        {
            bytes = null;
            contentType = "image/png";

            string key = BuildImageCacheKey(kind, uid);
            string filePath = null;

            if (_graphicsIndex.TryGetValue(key, out string indexedPath) && !string.IsNullOrEmpty(indexedPath))
            {
                filePath = indexedPath;
            }
            else if (!string.IsNullOrEmpty(_graphicsRoot))
            {
                // Quick on-demand check in case user dropped a file after startup
                string uidStr = uid.ToString(CultureInfo.InvariantCulture);
                string sub = kind == "person" ? "faces"
                    : kind == "club" ? "logos"
                    : kind == "nation" ? "flags"
                    : "kits";
                string direct = Path.Combine(_graphicsRoot, sub, uidStr + ".png");
                if (File.Exists(direct))
                {
                    filePath = direct;
                    _graphicsIndex[key] = direct;
                }
            }

            if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath)) return false;

            try
            {
                var fi = new FileInfo(filePath);
                if (fi.Length <= 0 || fi.Length > ImageMaxSingleFileBytes) return false;
                byte[] data = File.ReadAllBytes(filePath);
                if (data == null || data.Length == 0) return false;
                bytes = data;
                contentType = DetectImageContentType(data, filePath);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static string DetectImageContentType(byte[] data, string filePath)
        {
            if (data != null && data.Length >= 12)
            {
                if (data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47)
                {
                    return "image/png";
                }
                if (data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF)
                {
                    return "image/jpeg";
                }
                if (data[0] == 0x52 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x46
                    && data[8] == 0x57 && data[9] == 0x45 && data[10] == 0x42 && data[11] == 0x50)
                {
                    return "image/webp";
                }
            }

            string ext = Path.GetExtension(filePath ?? "");
            if (string.Equals(ext, ".jpg", StringComparison.OrdinalIgnoreCase)
                || string.Equals(ext, ".jpeg", StringComparison.OrdinalIgnoreCase))
            {
                return "image/jpeg";
            }
            if (string.Equals(ext, ".webp", StringComparison.OrdinalIgnoreCase))
            {
                return "image/webp";
            }
            return "image/png";
        }

        // =========================================================================
        // SOURCE 2: In-Game Unity Texture2D / Addressables (Main Thread)
        // =========================================================================

        private byte[] TryResolveInGameImageBytes(int uid, string kind, string refKey)
        {
            var tcs = new TaskCompletionSource<byte[]>();
            int cancelled = 0;
            Func<bool> isCancelled = () => Volatile.Read(ref cancelled) != 0;

            _mainQueue.Enqueue(() =>
            {
                if (isCancelled())
                {
                    tcs.TrySetResult(null);
                    return;
                }

                try
                {
                    ResolveInGameImageOnMainThread(uid, kind, refKey, isCancelled, bytes =>
                    {
                        tcs.TrySetResult(bytes);
                    });
                }
                catch
                {
                    tcs.TrySetResult(null);
                }
            });

            if (tcs.Task.Wait(ImageMainThreadTimeoutMs))
            {
                return tcs.Task.Result;
            }

            Interlocked.Exchange(ref cancelled, 1);
            return null;
        }

        private void ResolveInGameImageOnMainThread(
            int uid,
            string kind,
            string refKey,
            Func<bool> isCancelled,
            Action<byte[]> onDone)
        {
            string addressableId = ResolveAddressableIdOnMainThread(uid, kind, refKey);

            // Step 1: Check already-loaded Unity Texture2D objects in memory (instant, zero I/O)
            UnityEngine.Texture2D loadedTex = FindLoadedTexture2D(uid, kind, addressableId);
            if (loadedTex != null)
            {
                byte[] encoded = EncodeTextureToPngSafe(loadedTex, null);
                if (encoded != null && encoded.Length > 0)
                {
                    onDone(encoded);
                    return;
                }
            }

            // Step 2: Try Addressables lookup when FM27 provided a valid addressable ID
            if (string.IsNullOrEmpty(addressableId))
            {
                onDone(null);
                return;
            }

            if (TryLoadTextureViaAddressablesAsync(addressableId, isCancelled, onDone))
            {
                return;
            }

            onDone(null);
        }

        private static string ResolveAddressableIdOnMainThread(int uid, string kind, string refKey)
        {
            // refKey is accepted for API compatibility; UID -> DatabaseObjectImageHelpers is the primary resolver.
            _ = refKey;

            FM.UI.DatabaseTableType tableType;
            switch (kind)
            {
                case "club":
                    tableType = FM.UI.DatabaseTableType.Club;
                    break;
                case "nation":
                    tableType = FM.UI.DatabaseTableType.Nation;
                    break;
                case "kit":
                    tableType = FM.UI.DatabaseTableType.Club;
                    break;
                default:
                    tableType = FM.UI.DatabaseTableType.Person;
                    break;
            }

            try
            {
                string addr = DatabaseObjectImageHelpers.ConvertObjectIDToAddressableID(uid, tableType);
                if (!string.IsNullOrWhiteSpace(addr))
                {
                    return addr.Trim();
                }
            }
            catch { }

            if (kind == "kit")
            {
                try
                {
                    string teamAddr = DatabaseObjectImageHelpers.ConvertObjectIDToAddressableID(uid, FM.UI.DatabaseTableType.Team);
                    if (!string.IsNullOrWhiteSpace(teamAddr))
                    {
                        return teamAddr.Trim();
                    }
                }
                catch { }
            }

            return null;
        }

        private static UnityEngine.Texture2D FindLoadedTexture2D(int uid, string kind, string addressableId)
        {
            string uidStr = uid.ToString(CultureInfo.InvariantCulture);
            string newgenUidStr = "r-" + uidStr;
            string addrStem = "";
            if (!string.IsNullOrEmpty(addressableId))
            {
                int slash = addressableId.LastIndexOf('/');
                addrStem = slash >= 0 ? addressableId.Substring(slash + 1) : addressableId;
                int dot = addrStem.LastIndexOf('.');
                if (dot > 0) addrStem = addrStem.Substring(0, dot);
            }

            try
            {
                var allObjects = UnityEngine.Resources.FindObjectsOfTypeAll(Il2CppType.Of<UnityEngine.Texture2D>());
                if (allObjects == null || allObjects.Length == 0) return null;

                UnityEngine.Texture2D secondaryMatch = null;

                for (int i = 0; i < allObjects.Length; i++)
                {
                    var obj = allObjects[i];
                    if (obj == null) continue;

                    string name = obj.name;
                    if (string.IsNullOrEmpty(name)) continue;

                    bool exactMatch = false;
                    bool kindUidMatch = false;

                    if (!string.IsNullOrEmpty(addressableId)
                        && (string.Equals(name, addressableId, StringComparison.OrdinalIgnoreCase)
                            || (!string.IsNullOrEmpty(addrStem) && string.Equals(name, addrStem, StringComparison.OrdinalIgnoreCase))))
                    {
                        exactMatch = true;
                    }
                    else if (string.Equals(name, uidStr, StringComparison.OrdinalIgnoreCase)
                        || string.Equals(name, newgenUidStr, StringComparison.OrdinalIgnoreCase))
                    {
                        kindUidMatch = true;
                    }
                    else if (ContainsBoundedUidToken(name, uidStr) && MatchesKindHint(name, kind))
                    {
                        kindUidMatch = true;
                    }

                    if (!exactMatch && !kindUidMatch) continue;

                    var tex = obj.TryCast<UnityEngine.Texture2D>();
                    if (tex == null) continue;
                    int w = tex.width;
                    int h = tex.height;
                    if (w < 16 || h < 16 || w > 2048 || h > 2048) continue;

                    if (exactMatch) return tex;
                    if (secondaryMatch == null || (w * h > secondaryMatch.width * secondaryMatch.height))
                    {
                        secondaryMatch = tex;
                    }
                }

                return secondaryMatch;
            }
            catch
            {
                return null;
            }
        }

        private static bool ContainsBoundedUidToken(string text, string uidStr)
        {
            if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(uidStr)) return false;
            int idx = text.IndexOf(uidStr, StringComparison.Ordinal);
            while (idx >= 0)
            {
                bool leftOk = idx == 0 || !char.IsDigit(text[idx - 1]);
                int end = idx + uidStr.Length;
                bool rightOk = end >= text.Length || !char.IsDigit(text[end]);
                if (leftOk && rightOk) return true;
                idx = text.IndexOf(uidStr, idx + 1, StringComparison.Ordinal);
            }
            return false;
        }

        private static bool MatchesKindHint(string texName, string kind)
        {
            if (string.IsNullOrEmpty(texName)) return false;
            switch (kind)
            {
                case "person":
                    return texName.IndexOf("portrait", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("person", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("face", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("newgen", StringComparison.OrdinalIgnoreCase) >= 0;
                case "club":
                    return texName.IndexOf("club", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("logo", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("badge", StringComparison.OrdinalIgnoreCase) >= 0;
                case "nation":
                    return texName.IndexOf("nation", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("flag", StringComparison.OrdinalIgnoreCase) >= 0;
                case "kit":
                    return texName.IndexOf("kit", StringComparison.OrdinalIgnoreCase) >= 0
                        || texName.IndexOf("shirt", StringComparison.OrdinalIgnoreCase) >= 0;
                default:
                    return false;
            }
        }

        private static bool TryLoadTextureViaAddressablesAsync(
            string addressableId,
            Func<bool> isCancelled,
            Action<byte[]> onDone)
        {
            Il2CppSystem.Object keyObj = (Il2CppSystem.String)addressableId;

            // Try Texture2D location first
            IResourceLocation texLocation = FindFirstAddressableLocation(keyObj, Il2CppType.Of<UnityEngine.Texture2D>());
            if (texLocation != null)
            {
                try
                {
                    var handle = Addressables.LoadAssetAsync<UnityEngine.Texture2D>(texLocation);
                    if (!handle.IsValid()) return false;

                    if (handle.IsDone)
                    {
                        byte[] png = null;
                        try
                        {
                            if (handle.Status == AsyncOperationStatus.Succeeded && handle.Result != null)
                            {
                                png = EncodeTextureToPngSafe(handle.Result, null);
                            }
                        }
                        finally
                        {
                            try { if (handle.IsValid()) Addressables.Release(handle); } catch { }
                        }
                        onDone(png);
                        return true;
                    }

                    Action<AsyncOperationHandle<UnityEngine.Texture2D>> completedCb = h =>
                    {
                        byte[] png = null;
                        try
                        {
                            if (!isCancelled() && h.IsValid() && h.Status == AsyncOperationStatus.Succeeded && h.Result != null)
                            {
                                png = EncodeTextureToPngSafe(h.Result, null);
                            }
                        }
                        catch { }
                        finally
                        {
                            try { if (h.IsValid()) Addressables.Release(h); } catch { }
                            onDone(png);
                        }
                    };
                    handle.add_Completed((Il2CppSystem.Action<AsyncOperationHandle<UnityEngine.Texture2D>>)completedCb);
                    return true;
                }
                catch
                {
                    return false;
                }
            }

            // Fallback: Try Sprite location (common for licensed club crests/flags in Unity UI)
            IResourceLocation spriteLocation = FindFirstAddressableLocation(keyObj, Il2CppType.Of<UnityEngine.Sprite>());
            if (spriteLocation != null)
            {
                try
                {
                    var handle = Addressables.LoadAssetAsync<UnityEngine.Sprite>(spriteLocation);
                    if (!handle.IsValid()) return false;

                    if (handle.IsDone)
                    {
                        byte[] png = null;
                        try
                        {
                            if (handle.Status == AsyncOperationStatus.Succeeded && handle.Result != null)
                            {
                                png = EncodeSpriteToPngSafe(handle.Result);
                            }
                        }
                        finally
                        {
                            try { if (handle.IsValid()) Addressables.Release(handle); } catch { }
                        }
                        onDone(png);
                        return true;
                    }

                    Action<AsyncOperationHandle<UnityEngine.Sprite>> completedCb = h =>
                    {
                        byte[] png = null;
                        try
                        {
                            if (!isCancelled() && h.IsValid() && h.Status == AsyncOperationStatus.Succeeded && h.Result != null)
                            {
                                png = EncodeSpriteToPngSafe(h.Result);
                            }
                        }
                        catch { }
                        finally
                        {
                            try { if (h.IsValid()) Addressables.Release(h); } catch { }
                            onDone(png);
                        }
                    };
                    handle.add_Completed((Il2CppSystem.Action<AsyncOperationHandle<UnityEngine.Sprite>>)completedCb);
                    return true;
                }
                catch
                {
                    return false;
                }
            }

            return false;
        }

        private static IResourceLocation FindFirstAddressableLocation(Il2CppSystem.Object keyObj, Il2CppSystem.Type assetType)
        {
            AsyncOperationHandle<Il2CppSystem.Collections.Generic.IList<IResourceLocation>> locHandle = default;
            bool hasHandle = false;
            try
            {
                locHandle = Addressables.LoadResourceLocationsAsync(keyObj, assetType);
                hasHandle = locHandle.IsValid();
                if (!hasHandle) return null;

                var list = locHandle.WaitForCompletion();
                if (list != null)
                {
                    var coll = list.TryCast<Il2CppSystem.Collections.Generic.ICollection<IResourceLocation>>();
                    if (coll != null && coll.Count > 0)
                    {
                        return list[0];
                    }
                    var concrete = list.TryCast<Il2CppSystem.Collections.Generic.List<IResourceLocation>>();
                    if (concrete != null && concrete.Count > 0)
                    {
                        return concrete[0];
                    }
                }
            }
            catch { }
            finally
            {
                if (hasHandle)
                {
                    try { if (locHandle.IsValid()) Addressables.Release(locHandle); } catch { }
                }
            }
            return null;
        }

        private static byte[] EncodeSpriteToPngSafe(UnityEngine.Sprite sprite)
        {
            if (sprite == null) return null;
            UnityEngine.Texture2D tex = sprite.texture;
            if (tex == null) return null;

            UnityEngine.Rect? crop = null;
            try
            {
                UnityEngine.Rect r = sprite.textureRect;
                if (r.width >= 8f && r.height >= 8f && (r.width < tex.width || r.height < tex.height))
                {
                    crop = r;
                }
            }
            catch { }

            return EncodeTextureToPngSafe(tex, crop);
        }

        private static byte[] EncodeTextureToPngSafe(UnityEngine.Texture2D source, UnityEngine.Rect? cropRect)
        {
            if (source == null) return null;

            int srcW = source.width;
            int srcH = source.height;
            if (srcW <= 0 || srcH <= 0 || srcW > 4096 || srcH > 4096) return null;

            int targetW = srcW;
            int targetH = srcH;
            bool hasCrop = cropRect.HasValue;

            if (!hasCrop && (targetW > ImageMaxEncodedDimension || targetH > ImageMaxEncodedDimension))
            {
                double scale = Math.Min((double)ImageMaxEncodedDimension / targetW, (double)ImageMaxEncodedDimension / targetH);
                targetW = Math.Max(16, (int)Math.Round(targetW * scale));
                targetH = Math.Max(16, (int)Math.Round(targetH * scale));
            }

            UnityEngine.RenderTexture prevActive = UnityEngine.RenderTexture.active;
            UnityEngine.RenderTexture tempRt = null;
            UnityEngine.Texture2D readable = null;

            try
            {
                int rtW = hasCrop ? srcW : targetW;
                int rtH = hasCrop ? srcH : targetH;

                tempRt = UnityEngine.RenderTexture.GetTemporary(
                    rtW,
                    rtH,
                    0,
                    UnityEngine.RenderTextureFormat.ARGB32,
                    UnityEngine.RenderTextureReadWrite.sRGB);

                UnityEngine.Graphics.Blit(source, tempRt);
                UnityEngine.RenderTexture.active = tempRt;

                int readX = 0;
                int readY = 0;
                int readW = rtW;
                int readH = rtH;

                if (hasCrop)
                {
                    var r = cropRect.Value;
                    readX = Math.Max(0, Math.Min(rtW - 1, (int)Math.Floor(r.x)));
                    readY = Math.Max(0, Math.Min(rtH - 1, (int)Math.Floor(r.y)));
                    readW = Math.Max(1, Math.Min(rtW - readX, (int)Math.Ceiling(r.width)));
                    readH = Math.Max(1, Math.Min(rtH - readY, (int)Math.Ceiling(r.height)));
                }

                readable = new UnityEngine.Texture2D(readW, readH, UnityEngine.TextureFormat.RGBA32, false);
                readable.ReadPixels(new UnityEngine.Rect(readX, readY, readW, readH), 0, 0);
                readable.Apply(false, false);

                var il2Bytes = UnityEngine.ImageConversion.EncodeToPNG(readable);
                if (il2Bytes == null || il2Bytes.Length == 0) return null;

                byte[] managed = new byte[il2Bytes.Length];
                il2Bytes.CopyTo(managed, 0);
                return managed;
            }
            catch
            {
                return null;
            }
            finally
            {
                UnityEngine.RenderTexture.active = prevActive;
                if (tempRt != null)
                {
                    try { UnityEngine.RenderTexture.ReleaseTemporary(tempRt); } catch { }
                }
                if (readable != null)
                {
                    try { UnityEngine.Object.DestroyImmediate(readable); } catch { }
                }
            }
        }
    }
}
