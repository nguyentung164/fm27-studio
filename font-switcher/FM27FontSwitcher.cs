using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;
using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.Injection;
using SI.Lattice.uss;
using SI.UI;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.TextCore;
using UnityEngine.TextCore.LowLevel;
using UnityEngine.TextCore.Text;
using UnityEngine.UIElements;

namespace FM27FontSwitcher
{
    public sealed class FontPreset
    {
        public string Id = "";
        public string Name = "";
        public string Description = "";
        public int Order = 999;
        public string Folder = "";
        public readonly Dictionary<int, string> WeightPaths = new Dictionary<int, string>();

        public string GetPathForWeight(int weight)
        {
            if (WeightPaths.TryGetValue(weight, out var p) && File.Exists(p)) return p;
            if (weight == 500 && WeightPaths.TryGetValue(400, out p) && File.Exists(p)) return p;
            if (weight == 600 && WeightPaths.TryGetValue(700, out p) && File.Exists(p)) return p;
            if (weight == 700 && WeightPaths.TryGetValue(600, out p) && File.Exists(p)) return p;
            if (WeightPaths.TryGetValue(400, out p) && File.Exists(p)) return p;
            foreach (var kv in WeightPaths)
                if (File.Exists(kv.Value)) return kv.Value;
            return null;
        }
    }

    internal sealed class AccentPalette
    {
        public string Id;
        public string Name;
        public string SwatchHex;
        public string Primary;
        public string PrimarySoft;
        public string Accent;
        public string Light;
        public string HorizonSoft;
        public string Cloud;
        public string Tint120;
    }

    internal sealed class SwitcherConfig
    {
        // Font settings
        public string BodyFontId = "barlow-semi-condensed";
        public string HeadingFontId = "barlow-semi-condensed";
        public bool SplitFonts = false;
        public float FontScale = 1.00f;        // 0.85 .. 1.20
        public int WeightBoost = 0;            // 0=Default, 1=BoldClear, 2=ExtraBold
        public float SdfDilate = 0.00f;        // -0.08, 0.00, 0.06, 0.12
        public float LetterSpacing = 0.0f;     // -0.5, 0.0, 0.5, 1.0
        public float LineHeight = 1.00f;       // 0.95, 1.00, 1.08, 1.15

        // UI Theme & Appearance settings
        public string AccentId = "default";        // default, blue, red, emerald, gold, violet, silver
        public string BgMode = "default";          // default, oled, charcoal, midnight, img:<filename>
        public int BgDimPercent = 55;              // 35, 55, 75, 90 (brightness/dimmer for image bg)
        public string CardStyle = "default";       // default, solid, glass, translucent
        public string CardRadius = "default";      // default, sharp, medium, rounded
        public int TextContrast = 0;               // 0=Default, 1=Medium, 2=High
        public int TableDensity = 1;               // 0=Compact, 1=Default, 2=Relaxed
        public int FastUi = 0;                     // 0=Default, 1=Fast(0.04s), 2=Instant(0s)
        public string TacticsPalette = "default";  // default, vibrant, classic, pastel

        // Plugin UX settings
        public bool ShowTopBarButton = true;
        public int TopBarIconSize = 18;            // 14, 16, 18, 20, 24 (matches native FM27 ~15px icons at 18px)
        public bool SyncJonukasMenuStyle = true;   // Restyle Jonukas Enhanced (F10) menu to match FM27 UI & Font
        public string Hotkey = "F8";               // F6, F7, F8, F12, None
        public float PanelX = -1f;
        public float PanelY = -1f;

        public void ResetDefaults()
        {
            BodyFontId = "barlow-semi-condensed";
            HeadingFontId = "barlow-semi-condensed";
            SplitFonts = false;
            FontScale = 1.00f;
            WeightBoost = 0;
            SdfDilate = 0.00f;
            LetterSpacing = 0.0f;
            LineHeight = 1.00f;

            AccentId = "default";
            BgMode = "default";
            BgDimPercent = 55;
            CardStyle = "default";
            CardRadius = "default";
            TextContrast = 0;
            TableDensity = 1;
            FastUi = 0;
            TacticsPalette = "default";

            ShowTopBarButton = true;
            TopBarIconSize = 18;
            SyncJonukasMenuStyle = true;
            Hotkey = "F8";
            PanelX = -1f;
            PanelY = -1f;
        }

        public bool HasAnyUssOverride()
        {
            return SplitFonts
                   || Math.Abs(LetterSpacing) >= 0.01f
                   || AccentId != "default"
                   || BgMode != "default"
                   || CardStyle != "default"
                   || CardRadius != "default"
                   || TextContrast != 0
                   || TableDensity != 1
                   || FastUi != 0
                   || TacticsPalette != "default";
        }

        public static SwitcherConfig Load(string cfgPath, string legacySelectionPath)
        {
            var cfg = new SwitcherConfig();
            try
            {
                if (File.Exists(cfgPath))
                {
                    foreach (var raw in File.ReadAllLines(cfgPath))
                    {
                        var line = raw.Trim();
                        if (line.Length == 0 || line.StartsWith("#")) continue;
                        int eq = line.IndexOf('=');
                        if (eq <= 0) continue;
                        var k = line.Substring(0, eq).Trim().ToLowerInvariant();
                        var v = line.Substring(eq + 1).Trim();
                        switch (k)
                        {
                            case "body_font": if (v.Length > 0) cfg.BodyFontId = v; break;
                            case "heading_font": if (v.Length > 0) cfg.HeadingFontId = v; break;
                            case "split_fonts": if (bool.TryParse(v, out var b1)) cfg.SplitFonts = b1; break;
                            case "font_scale": if (TryFloat(v, out var f1)) cfg.FontScale = Clamp(f1, 0.85f, 1.20f); break;
                            case "weight_boost": if (int.TryParse(v, out var i1)) cfg.WeightBoost = Math.Max(0, Math.Min(2, i1)); break;
                            case "sdf_dilate": if (TryFloat(v, out var f2)) cfg.SdfDilate = Clamp(f2, -0.10f, 0.16f); break;
                            case "letter_spacing": if (TryFloat(v, out var f3)) cfg.LetterSpacing = Clamp(f3, -1.0f, 2.0f); break;
                            case "line_height": if (TryFloat(v, out var f4)) cfg.LineHeight = Clamp(f4, 0.90f, 1.25f); break;

                            case "accent_id": if (v.Length > 0) cfg.AccentId = v; break;
                            case "bg_mode": if (v.Length > 0) cfg.BgMode = v; break;
                            case "bg_dim": if (int.TryParse(v, out var dim)) cfg.BgDimPercent = Math.Max(20, Math.Min(100, dim)); break;
                            case "card_style": if (v.Length > 0) cfg.CardStyle = v; break;
                            case "card_radius": if (v.Length > 0) cfg.CardRadius = v; break;
                            case "text_contrast": if (int.TryParse(v, out var tc)) cfg.TextContrast = Math.Max(0, Math.Min(2, tc)); break;
                            case "table_density": if (int.TryParse(v, out var td)) cfg.TableDensity = Math.Max(0, Math.Min(2, td)); break;
                            case "fast_ui": if (int.TryParse(v, out var fu)) cfg.FastUi = Math.Max(0, Math.Min(2, fu)); break;
                            case "tactics_palette": if (v.Length > 0) cfg.TacticsPalette = v; break;

                            case "show_topbar_button": if (bool.TryParse(v, out var b2)) cfg.ShowTopBarButton = b2; break;
                            case "topbar_icon_size": if (int.TryParse(v, out var tis)) cfg.TopBarIconSize = Math.Max(12, Math.Min(28, tis)); break;
                            case "sync_jonukas_menu": if (bool.TryParse(v, out var b3)) cfg.SyncJonukasMenuStyle = b3; break;
                            case "hotkey": if (v.Length > 0) cfg.Hotkey = v; break;
                            case "panel_x": if (TryFloat(v, out var px)) cfg.PanelX = px; break;
                            case "panel_y": if (TryFloat(v, out var py)) cfg.PanelY = py; break;
                        }
                    }
                }
                else if (File.Exists(legacySelectionPath))
                {
                    var legacy = File.ReadAllText(legacySelectionPath).Trim();
                    if (!string.IsNullOrEmpty(legacy))
                    {
                        cfg.BodyFontId = legacy;
                        cfg.HeadingFontId = legacy;
                    }
                }
            }
            catch { }

            if (!cfg.SplitFonts)
                cfg.HeadingFontId = cfg.BodyFontId;

            return cfg;
        }

        public void Save(string cfgPath, string legacySelectionPath)
        {
            try
            {
                var ic = CultureInfo.InvariantCulture;
                var lines = new[]
                {
                    "# FM27 UI & Font Customizer v3.2.0 settings",
                    $"body_font={BodyFontId}",
                    $"heading_font={(SplitFonts ? HeadingFontId : BodyFontId)}",
                    $"split_fonts={SplitFonts.ToString().ToLowerInvariant()}",
                    $"font_scale={FontScale.ToString("0.00", ic)}",
                    $"weight_boost={WeightBoost}",
                    $"sdf_dilate={SdfDilate.ToString("0.00", ic)}",
                    $"letter_spacing={LetterSpacing.ToString("0.0", ic)}",
                    $"line_height={LineHeight.ToString("0.00", ic)}",
                    $"accent_id={AccentId}",
                    $"bg_mode={BgMode}",
                    $"bg_dim={BgDimPercent}",
                    $"card_style={CardStyle}",
                    $"card_radius={CardRadius}",
                    $"text_contrast={TextContrast}",
                    $"table_density={TableDensity}",
                    $"fast_ui={FastUi}",
                    $"tactics_palette={TacticsPalette}",
                    $"show_topbar_button={ShowTopBarButton.ToString().ToLowerInvariant()}",
                    $"topbar_icon_size={TopBarIconSize}",
                    $"sync_jonukas_menu={SyncJonukasMenuStyle.ToString().ToLowerInvariant()}",
                    $"hotkey={Hotkey}",
                    $"panel_x={PanelX.ToString("0.0", ic)}",
                    $"panel_y={PanelY.ToString("0.0", ic)}",
                };
                File.WriteAllLines(cfgPath, lines);
                File.WriteAllText(legacySelectionPath, BodyFontId + Environment.NewLine);
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogWarning($"Config.Save error: {ex.Message}");
            }
        }

        private static bool TryFloat(string s, out float v)
            => float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v);

        private static float Clamp(float v, float lo, float hi)
            => v < lo ? lo : (v > hi ? hi : v);
    }

    [BepInDependency("de.jonukas.skin.enhanced", BepInDependency.DependencyFlags.SoftDependency)]
    [BepInPlugin(PluginGuid, PluginName, PluginVersion)]
    public class Plugin : BasePlugin
    {
        public const string PluginGuid = "vn.fm27.fontswitcher";
        public const string PluginName = "FM27 UI & Font Customizer";
        public const string PluginVersion = "3.2.0";

        internal static ManualLogSource Logger;
        internal static Harmony HarmonyInstance;
        internal static string PluginDir;
        internal static string FontsDir;
        internal static string BackgroundsDir;
        internal static string ConfigFile;
        internal static string LegacySelectionFile;

        public override void Load()
        {
            Logger = Log;
            PluginDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)
                        ?? Path.Combine(Paths.PluginPath, "FM27FontSwitcher");
            FontsDir = Path.Combine(PluginDir, "fonts");
            BackgroundsDir = Path.Combine(PluginDir, "backgrounds");
            ConfigFile = Path.Combine(PluginDir, "settings.cfg");
            LegacySelectionFile = Path.Combine(PluginDir, "selected_font.txt");

            try
            {
                var oldDll = Path.Combine(PluginDir, "FM27FontSwitcher.dll.old");
                if (File.Exists(oldDll)) File.Delete(oldDll);
            }
            catch { }

            FontEngineCore.Init();

            try
            {
                HarmonyInstance = new Harmony(PluginGuid);
                var loadFontMethod = AccessTools.Method(
                    typeof(FileSkinAssetLoader),
                    "LoadFont",
                    new[] { typeof(string), typeof(string) });

                if (loadFontMethod != null)
                {
                    HarmonyInstance.Patch(
                        loadFontMethod,
                        prefix: new HarmonyMethod(typeof(FontEngineCore), nameof(FontEngineCore.LoadFont_Prefix)),
                        postfix: new HarmonyMethod(typeof(FontEngineCore), nameof(FontEngineCore.LoadFont_Postfix)));
                    Logger.LogInfo("Hooked SI.Lattice.uss.FileSkinAssetLoader.LoadFont successfully.");
                }
                else
                {
                    Logger.LogWarning("Could not locate FileSkinAssetLoader.LoadFont; using runtime StyleSheet sync.");
                }

                FontSwitcherUI.TryPatchJonukasColourPanel();
            }
            catch (Exception ex)
            {
                Logger.LogError($"Harmony patch error: {ex}");
            }

            try
            {
                ClassInjector.RegisterTypeInIl2Cpp<FontSwitcherBehaviour>();
                AddComponent<FontSwitcherBehaviour>();
                Logger.LogInfo($"{PluginName} {PluginVersion} loaded ({FontEngineCore.Presets.Count} fonts, {FontEngineCore.BackgroundFiles.Count} backgrounds, hotkey='{FontEngineCore.Config.Hotkey}').");
            }
            catch (Exception ex)
            {
                Logger.LogError($"Failed to register FontSwitcherBehaviour: {ex}");
            }
        }
    }

    internal static class FontEngineCore
    {
        internal static readonly List<FontPreset> Presets = new List<FontPreset>();
        internal static readonly List<string> BackgroundFiles = new List<string>();
        internal static SwitcherConfig Config = new SwitcherConfig();
        internal static FontPreset BodyPreset;
        internal static FontPreset HeadingPreset;

        internal static readonly AccentPalette[] AccentPalettes = new[]
        {
            new AccentPalette { Id = "default", Name = "Mặc định", SwatchHex = "#7CCBF5", Primary = "#0D69A5", PrimarySoft = "#107EC6", Accent = "#36A5EF", Light = "#1C6FA6", HorizonSoft = "#B6DEF9", Cloud = "#A9D4EF", Tint120 = "#59B5F2" },
            new AccentPalette { Id = "blue",    Name = "Xanh FM",  SwatchHex = "#36A5EF", Primary = "#0D69A5", PrimarySoft = "#1285CF", Accent = "#36A5EF", Light = "#1C6FA6", HorizonSoft = "#B6DEF9", Cloud = "#A9D4EF", Tint120 = "#59B5F2" },
            new AccentPalette { Id = "red",     Name = "Đỏ CLB",   SwatchHex = "#E8454C", Primary = "#B51E26", PrimarySoft = "#D12B34", Accent = "#E8454C", Light = "#C22C34", HorizonSoft = "#F9B8BC", Cloud = "#F0A4A9", Tint120 = "#F2636A" },
            new AccentPalette { Id = "emerald", Name = "Xanh Ngọc",SwatchHex = "#28C78B", Primary = "#0E8558", PrimarySoft = "#14A16C", Accent = "#28C78B", Light = "#1B9466", HorizonSoft = "#B2F2D9", Cloud = "#9CE6C9", Tint120 = "#4AD8A2" },
            new AccentPalette { Id = "gold",    Name = "Vàng Gold",SwatchHex = "#F0BA3E", Primary = "#B07D12", PrimarySoft = "#CF961B", Accent = "#F0BA3E", Light = "#C48E1D", HorizonSoft = "#FBE6B0", Cloud = "#F5DA95", Tint120 = "#F6C95E" },
            new AccentPalette { Id = "violet",  Name = "Tím UCL",  SwatchHex = "#A875FF", Primary = "#6B38C2", PrimarySoft = "#814AD9", Accent = "#A875FF", Light = "#7A48CC", HorizonSoft = "#DFCCFF", Cloud = "#D1B8FA", Tint120 = "#BA91FF" },
            new AccentPalette { Id = "silver",  Name = "Bạc Nhám", SwatchHex = "#C2CAD4", Primary = "#5E6670", PrimarySoft = "#747D8A", Accent = "#C2CAD4", Light = "#7C8591", HorizonSoft = "#E6EBF0", Cloud = "#D6DCE3", Tint120 = "#CFD6DF" },
        };

        private static readonly Dictionary<string, FontAsset> SlotFontCache = new Dictionary<string, FontAsset>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, FontAsset> PreviewFontCache = new Dictionary<string, FontAsset>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<IntPtr, (float BaseScale, float BaseLineHeight)> BaseMetrics
            = new Dictionary<IntPtr, (float, float)>();
        private static readonly Dictionary<IntPtr, int> TrackedFontWeights = new Dictionary<IntPtr, int>();
        private static readonly HashSet<IntPtr> SyncedSheetPointers = new HashSet<IntPtr>();

        private static List<FontAsset> _cachedFallbacks;
        private static StyleSheet _nudgeSheet;
        private static StyleSheet _themeSheet;
        private static string _themeSheetKey = "";
        private static bool _loggedFaceInfoSync;

        // 1x1 fully transparent PNG used to reliably clear skin background-image textures via USSDecoder
        private static readonly byte[] BlankPngBytes = Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=");

        internal static void Init()
        {
            EnsureBlankPng();
            CleanupDisabledPresets();
            ScanPresets();
            ScanBackgrounds();
            Config = SwitcherConfig.Load(Plugin.ConfigFile, Plugin.LegacySelectionFile);
            ResolveActivePresets();
            Config.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
        }

        private static void EnsureBlankPng()
        {
            try
            {
                if (string.IsNullOrEmpty(Plugin.PluginDir)) return;
                Directory.CreateDirectory(Plugin.PluginDir);
                var blankPath = Path.Combine(Plugin.PluginDir, "_blank.png");
                if (!File.Exists(blankPath))
                    File.WriteAllBytes(blankPath, BlankPngBytes);
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogWarning($"EnsureBlankPng error: {ex.Message}");
            }
        }

        internal static AccentPalette GetActiveAccent()
        {
            return AccentPalettes.FirstOrDefault(a => string.Equals(a.Id, Config.AccentId, StringComparison.OrdinalIgnoreCase))
                   ?? AccentPalettes[0];
        }

        private static void CleanupDisabledPresets()
        {
            try
            {
                if (!Directory.Exists(Plugin.FontsDir)) return;
                foreach (var dir in Directory.GetDirectories(Plugin.FontsDir))
                {
                    if (File.Exists(Path.Combine(dir, ".disabled")))
                    {
                        try { Directory.Delete(dir, true); } catch { }
                    }
                }
            }
            catch { }
        }

        internal static void ScanPresets()
        {
            Presets.Clear();
            try
            {
                Directory.CreateDirectory(Plugin.FontsDir);
                foreach (var dir in Directory.GetDirectories(Plugin.FontsDir))
                {
                    var id = Path.GetFileName(dir);
                    if (string.IsNullOrWhiteSpace(id) || id.StartsWith("_") || id.StartsWith("."))
                        continue;
                    if (File.Exists(Path.Combine(dir, ".disabled")))
                        continue;

                    var preset = new FontPreset
                    {
                        Id = id,
                        Name = FormatFolderName(id),
                        Description = "Phông chữ tùy chỉnh (hỗ trợ tiếng Việt)",
                        Folder = dir
                    };

                    var metaPath = Path.Combine(dir, "preset.txt");
                    if (File.Exists(metaPath))
                    {
                        foreach (var raw in File.ReadAllLines(metaPath))
                        {
                            var line = raw.Trim();
                            if (line.Length == 0 || line.StartsWith("#")) continue;
                            int eq = line.IndexOf('=');
                            if (eq <= 0) continue;
                            var k = line.Substring(0, eq).Trim().ToLowerInvariant();
                            var v = line.Substring(eq + 1).Trim();
                            if (k == "name" && v.Length > 0) preset.Name = v;
                            else if (k == "desc" && v.Length > 0) preset.Description = v;
                            else if (k == "order" && int.TryParse(v, out var ord)) preset.Order = ord;
                        }
                    }

                    var ttfs = Directory.GetFiles(dir, "*.ttf", SearchOption.TopDirectoryOnly)
                        .Concat(Directory.GetFiles(dir, "*.otf", SearchOption.TopDirectoryOnly))
                        .OrderBy(x => x, StringComparer.OrdinalIgnoreCase)
                        .ToList();

                    if (ttfs.Count == 0) continue;

                    foreach (var ttf in ttfs)
                    {
                        var fn = Path.GetFileNameWithoutExtension(ttf).ToLowerInvariant();
                        if (fn == "400" || fn.Contains("regular") || fn.Contains("-400"))
                            preset.WeightPaths[400] = ttf;
                        else if (fn == "500" || fn.Contains("medium") || fn.Contains("-500"))
                            preset.WeightPaths[500] = ttf;
                        else if (fn == "600" || fn.Contains("semibold") || fn.Contains("demibold") || fn.Contains("-600"))
                            preset.WeightPaths[600] = ttf;
                        else if (fn == "700" || fn.Contains("bold") || fn.Contains("-700"))
                            preset.WeightPaths[700] = ttf;
                    }

                    if (preset.WeightPaths.Count == 0)
                        preset.WeightPaths[400] = ttfs[0];

                    Presets.Add(preset);
                }

                Presets.Sort((a, b) =>
                {
                    int c = a.Order.CompareTo(b.Order);
                    return c != 0 ? c : string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
                });
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogError($"ScanPresets error: {ex}");
            }
        }

        internal static void ScanBackgrounds()
        {
            BackgroundFiles.Clear();
            try
            {
                Directory.CreateDirectory(Plugin.BackgroundsDir);
                var exts = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png" };
                foreach (var file in Directory.GetFiles(Plugin.BackgroundsDir).OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
                {
                    if (exts.Contains(Path.GetExtension(file)))
                        BackgroundFiles.Add(Path.GetFileName(file));
                }
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogWarning($"ScanBackgrounds error: {ex.Message}");
            }
        }

        internal static string FormatFolderName(string id)
        {
            var parts = id.Replace('_', '-').Split(new[] { '-' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < parts.Length; i++)
            {
                if (parts[i].Length > 0)
                    parts[i] = char.ToUpperInvariant(parts[i][0]) + parts[i].Substring(1);
            }
            return string.Join(" ", parts);
        }

        internal static void ResolveActivePresets()
        {
            BodyPreset = FindPreset(Config.BodyFontId)
                         ?? FindPreset("barlow-semi-condensed")
                         ?? Presets.FirstOrDefault();

            HeadingPreset = Config.SplitFonts ? (FindPreset(Config.HeadingFontId) ?? BodyPreset) : BodyPreset;

            if (BodyPreset != null) Config.BodyFontId = BodyPreset.Id;
            if (HeadingPreset != null) Config.HeadingFontId = HeadingPreset.Id;

            // Validate custom bg file still exists
            if (Config.BgMode.StartsWith("img:", StringComparison.OrdinalIgnoreCase))
            {
                var fn = Config.BgMode.Substring(4);
                if (!File.Exists(Path.Combine(Plugin.BackgroundsDir, fn)))
                    Config.BgMode = "default";
            }
        }

        internal static FontPreset FindPreset(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            return Presets.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.OrdinalIgnoreCase));
        }

        internal static int MapBoostedWeight(int logicalSlot, int boost)
        {
            if (boost <= 0) return logicalSlot;
            if (boost == 1)
            {
                switch (logicalSlot)
                {
                    case 400: return 500;
                    case 500: return 600;
                    case 600: return 700;
                    default: return 700;
                }
            }
            switch (logicalSlot)
            {
                case 400: return 600;
                case 500: return 700;
                default: return 700;
            }
        }

        internal static FontPreset PresetForSlot(int logicalSlot)
        {
            if (Config.SplitFonts && logicalSlot >= 600)
                return HeadingPreset ?? BodyPreset;
            return BodyPreset ?? HeadingPreset;
        }

        internal static string ActiveSummaryShort()
        {
            if (BodyPreset == null) return "Chưa chọn";
            if (!Config.SplitFonts || HeadingPreset == null || HeadingPreset.Id == BodyPreset.Id)
                return BodyPreset.Name;
            return $"{HeadingPreset.Name} + {BodyPreset.Name}";
        }

        public static void LoadFont_Prefix(ref string absolutePath, string propertyName, out int __state)
        {
            __state = 0;
            try
            {
                if (string.IsNullOrEmpty(absolutePath)) return;
                var fn = Path.GetFileName(absolutePath);
                if (string.IsNullOrEmpty(fn)) return;
                var low = fn.ToLowerInvariant();
                if (!low.StartsWith("heft-") && !low.StartsWith("tafel-")) return;

                int logicalSlot = DetectWeightFromString(low);
                __state = logicalSlot;

                var preset = PresetForSlot(logicalSlot);
                if (preset == null) return;

                int actualWeight = MapBoostedWeight(logicalSlot, Config.WeightBoost);
                var mapped = preset.GetPathForWeight(actualWeight);
                if (!string.IsNullOrEmpty(mapped))
                    absolutePath = mapped;
            }
            catch { }
        }

        public static void LoadFont_Postfix(string absolutePath, UnityEngine.Object __result, int __state)
        {
            try
            {
                if (__result == null) return;
                var fa = __result.TryCast<FontAsset>();
                if (fa == null) return;

                if (__state != 0)
                    TrackedFontWeights[fa.Pointer] = __state;
                else if (!string.IsNullOrEmpty(absolutePath))
                {
                    var low = absolutePath.ToLowerInvariant();
                    if (low.Contains("fm27fontswitcher") || low.Contains("heft-") || low.Contains("tafel-"))
                        TrackedFontWeights[fa.Pointer] = DetectWeightFromString(Path.GetFileName(low));
                }
            }
            catch { }
        }

        internal static int DetectWeightFromString(string s)
        {
            if (string.IsNullOrEmpty(s)) return 400;
            var low = s.ToLowerInvariant();
            if (low.Contains("700") || low.Contains("bold") || low.Contains("fmuniverse"))
            {
                if (!low.Contains("semibold") && !low.Contains("demibold"))
                    return 700;
            }
            if (low.Contains("600") || low.Contains("semibold") || low.Contains("zahl") || low.Contains("eng") || low.Contains("leistenkern") || low.Contains("abcsocialcondensed"))
                return 600;
            if (low.Contains("500") || low.Contains("medium") || low.Contains("knopf"))
                return 500;
            return 400;
        }

        internal static int ClassifyFontAsset(FontAsset fa)
        {
            if (fa == null) return 0;
            if (TrackedFontWeights.TryGetValue(fa.Pointer, out int known))
                return known;

            string name = "";
            string srcPath = "";
            try { name = fa.name ?? ""; } catch { }
            try { srcPath = fa.m_SourceFontFilePath ?? ""; } catch { }

            var combined = (name + " " + srcPath).ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(combined)) return 0;

            if (combined.Contains("vnfs_prev_") ||
                combined.Contains("noto") ||
                combined.Contains("paperlogy") ||
                combined.Contains("languagefallback") ||
                combined.Contains("extraglyph") ||
                combined.Contains("arabic") ||
                combined.Contains("icon") ||
                combined.Contains("symbol") ||
                combined.Contains("emoji") ||
                combined.Contains("awesome") ||
                combined.Contains("glyph"))
            {
                return 0;
            }

            int weight = 0;
            if (combined.Contains("heft-") || combined.Contains("heft ") ||
                combined.Contains("tafel-") || combined.Contains("tafel ") ||
                combined.Contains("vnfs_slot_") ||
                combined.Contains("fm27fontswitcher"))
                weight = DetectWeightFromString(combined);
            else if (combined.Contains("abcsocialcondensed")) weight = 600;
            else if (combined.Contains("abcsocial")) weight = 400;
            else if (combined.Contains("fmuniverse")) weight = 700;

            if (weight != 0)
                TrackedFontWeights[fa.Pointer] = weight;

            return weight;
        }

        private static List<FontAsset> DiscoverGameFallbacks()
        {
            if (_cachedFallbacks != null && _cachedFallbacks.Count > 0 && _cachedFallbacks.All(f => f != null))
                return _cachedFallbacks;

            var list = new List<FontAsset>();
            try
            {
                var all = Resources.FindObjectsOfTypeAll(Il2CppType.Of<FontAsset>());
                FontAsset noto = null;
                FontAsset extra = null;
                FontAsset abcSocial = null;

                foreach (var obj in all)
                {
                    var fa = obj?.TryCast<FontAsset>();
                    if (fa == null) continue;
                    var n = (fa.name ?? "").ToLowerInvariant();
                    if (n == "notosans-regular sdf" || (n.Contains("notosans-regular") && !n.Contains("jp") && !n.Contains("sc") && !n.Contains("arabic")))
                        noto = fa;
                    else if (n.Contains("extraglyphs"))
                        extra = fa;
                    else if (n == "abcsocial-regular sdf")
                        abcSocial = fa;
                }

                if (noto != null) list.Add(noto);

                if (abcSocial != null && abcSocial.fallbackFontAssetTable != null)
                {
                    for (int i = 0; i < abcSocial.fallbackFontAssetTable.Count; i++)
                    {
                        var fb = abcSocial.fallbackFontAssetTable[i];
                        if (fb == null) continue;
                        var fn = (fb.name ?? "").ToLowerInvariant();
                        if (fn.Contains("abcsocial") || fn.Contains("fmuniverse") || fn.Contains("vnfs_"))
                            continue;
                        if (!list.Any(x => x.Pointer == fb.Pointer))
                            list.Add(fb);
                    }
                }

                if (extra != null && !list.Any(x => x.Pointer == extra.Pointer))
                    list.Add(extra);

                if (list.Count > 0)
                    _cachedFallbacks = list;
            }
            catch { }
            return list;
        }

        private static FontAsset CreateManagedFontAsset(string path, string assetName)
        {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return null;
            try
            {
                var fa = FontAsset.CreateFontAsset(
                    path, 0, 90, 9,
                    GlyphRenderMode.SDFAA, 1024, 1024,
                    AtlasPopulationMode.Dynamic, true);

                if (fa == null) return null;
                fa.name = assetName;
                fa.hideFlags = HideFlags.DontUnloadUnusedAsset;

                var fi = fa.faceInfo;
                BaseMetrics[fa.Pointer] = (fi.scale > 0.001f ? fi.scale : 1.0f, fi.lineHeight);

                var fbs = DiscoverGameFallbacks();
                if (fbs.Count > 0)
                {
                    var ilList = new Il2CppSystem.Collections.Generic.List<FontAsset>();
                    foreach (var fb in fbs)
                    {
                        if (fb != null && fb.Pointer != fa.Pointer)
                            ilList.Add(fb);
                    }
                    fa.fallbackFontAssetTable = ilList;
                }

                return fa;
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogError($"CreateManagedFontAsset failed ({path}): {ex}");
                return null;
            }
        }

        internal static FontAsset GetOrCreateSlotFont(FontPreset preset, int logicalSlot, int actualFileWeight)
        {
            if (preset == null) return null;
            string key = $"{preset.Id}|s{logicalSlot}|w{actualFileWeight}";
            if (SlotFontCache.TryGetValue(key, out var existing) && existing != null)
                return existing;

            var path = preset.GetPathForWeight(actualFileWeight);
            var fa = CreateManagedFontAsset(path, $"VNFS_SLOT_{preset.Id}_s{logicalSlot}_w{actualFileWeight}");
            if (fa != null)
            {
                SlotFontCache[key] = fa;
                TrackedFontWeights[fa.Pointer] = logicalSlot;
            }
            return fa;
        }

        internal static FontAsset GetOrCreatePreviewFont(FontPreset preset, int weight)
        {
            if (preset == null) return null;
            string key = $"{preset.Id}|p{weight}";
            if (PreviewFontCache.TryGetValue(key, out var existing) && existing != null)
                return existing;

            var path = preset.GetPathForWeight(weight);
            var fa = CreateManagedFontAsset(path, $"VNFS_PREV_{preset.Id}_{weight}");
            if (fa != null)
                PreviewFontCache[key] = fa;
            return fa;
        }

        internal static FontAsset GetUiChromeFont(int weight)
        {
            var preset = BodyPreset ?? Presets.FirstOrDefault();
            if (preset == null) return null;
            return GetOrCreatePreviewFont(preset, weight)
                   ?? GetOrCreatePreviewFont(preset, 400);
        }

        private static void ApplyLiveMetricsToFont(FontAsset fa)
        {
            if (fa == null) return;
            try
            {
                if (!BaseMetrics.TryGetValue(fa.Pointer, out var bm))
                {
                    var cur = fa.faceInfo;
                    bm = (cur.scale > 0.001f ? cur.scale : 1.0f, cur.lineHeight);
                    BaseMetrics[fa.Pointer] = bm;
                }

                var fi = fa.faceInfo;
                fi.scale = bm.BaseScale * Config.FontScale;
                if (bm.BaseLineHeight > 0.01f)
                    fi.lineHeight = bm.BaseLineHeight * Config.LineHeight;
                fa.faceInfo = fi;

                // v3.2.0 fix: File-loaded FontAssets have sourceFontFile == null.
                // Ensure nativeFontAsset exists and push FaceInfo directly to native TextCore
                // so FontScale and LineHeight take effect immediately.
                try
                {
                    if (fa.nativeFontAsset == IntPtr.Zero)
                        fa.EnsureNativeFontAssetIsCreated();
                    var nativePtr = fa.nativeFontAsset;
                    if (nativePtr != IntPtr.Zero)
                    {
                        FontAsset.UpdateFaceInfo(nativePtr, fi);
                        if (!_loggedFaceInfoSync)
                        {
                            _loggedFaceInfoSync = true;
                            Plugin.Logger?.LogInfo($"Synced native TextCore FaceInfo (scale={fi.scale.ToString("0.00", CultureInfo.InvariantCulture)}, lineHeight={fi.lineHeight.ToString("0.0", CultureInfo.InvariantCulture)}).");
                        }
                    }
                    else
                    {
                        fa.UpdateFaceInfo();
                    }
                }
                catch (Exception ex)
                {
                    Plugin.Logger?.LogWarning($"UpdateFaceInfo(ptr, fi) failed, trying fallback: {ex.Message}");
                    try { fa.UpdateFaceInfo(); } catch { }
                }
            }
            catch { }
        }

        private static StyleSheet GetNudgeSheet()
        {
            if (_nudgeSheet != null) return _nudgeSheet;
            try
            {
                var loader = new FileSkinAssetLoader(null).Cast<ISkinAssetLoader>();
                var resolver = ConfinedSkinResolver.Create(Plugin.PluginDir, loader);
                var report = new USSDecoder.ReportBuilder();
                _nudgeSheet = USSDecoder.DecodeTextInternal(".__vnfs_nudge__ { opacity: 1; }", resolver, report);
                if (_nudgeSheet != null)
                {
                    _nudgeSheet.name = "vnfs:nudge.uss";
                    _nudgeSheet.hideFlags = HideFlags.DontUnloadUnusedAsset;
                }
            }
            catch { }
            return _nudgeSheet;
        }

        // Compiles all active UI Appearance + Typography USS overrides into a single dynamic stylesheet (vnfs:theme.uss)
        private static StyleSheet GetOrBuildThemeSheet(Dictionary<int, FontAsset> targetBySlot = null)
        {
            if (!Config.HasAnyUssOverride())
            {
                _themeSheet = null;
                _themeSheetKey = "";
                return null;
            }

            EnsureBlankPng();

            var ic = CultureInfo.InvariantCulture;
            string splitKey = Config.SplitFonts
                ? $"{HeadingPreset?.Id ?? ""}:{MapBoostedWeight(700, Config.WeightBoost)}:{MapBoostedWeight(600, Config.WeightBoost)}"
                : "off";
            string key = $"{splitKey}|{Config.LetterSpacing.ToString("0.0", ic)}|{Config.AccentId}|{Config.BgMode}|{Config.BgDimPercent}|{Config.CardStyle}|{Config.CardRadius}|{Config.TextContrast}|{Config.TableDensity}|{Config.FastUi}|{Config.TacticsPalette}";
            if (_themeSheet != null && _themeSheetKey == key)
            {
                SyncThemeSheetFonts(_themeSheet, targetBySlot);
                return _themeSheet;
            }

            var sb = new StringBuilder(4096);

            // 1. :root variable overrides
            var rootVars = new StringBuilder(2048);

            // 1a. Split heading/body fonts: also redirect Jonukas/FM27 thematic/condensed vars
            string headingRel700 = null;
            string headingRel600 = null;
            if (Config.SplitFonts && HeadingPreset != null && BodyPreset != null
                && !string.Equals(HeadingPreset.Id, BodyPreset.Id, StringComparison.OrdinalIgnoreCase))
            {
                headingRel700 = GetRelativeFontUrl(HeadingPreset, MapBoostedWeight(700, Config.WeightBoost));
                headingRel600 = GetRelativeFontUrl(HeadingPreset, MapBoostedWeight(600, Config.WeightBoost)) ?? headingRel700;
                if (!string.IsNullOrEmpty(headingRel700))
                    rootVars.AppendLine($"    --typography-family-thematic: url(\"{headingRel700}\");");
                if (!string.IsNullOrEmpty(headingRel600))
                    rootVars.AppendLine($"    --typography-family-condensed: url(\"{headingRel600}\");");
            }

            // 1b. Accent palette (full FM27 + Jonukas variable coverage)
            if (Config.AccentId != "default")
            {
                var a = GetActiveAccent();
                rootVars.AppendLine($"    --brand-theme-primary: {a.Primary};");
                rootVars.AppendLine($"    --brand-theme-primary-soft: {a.PrimarySoft};");
                rootVars.AppendLine($"    --brand-theme-primary-accent: {a.Primary};");
                rootVars.AppendLine($"    --brand-theme-primary-accent-soft: {a.PrimarySoft};");
                rootVars.AppendLine($"    --brand-theme-light: {a.Light};");
                rootVars.AppendLine($"    --brand-theme-accent: {a.Accent};");
                rootVars.AppendLine($"    --brand-theme-primary-08: {a.Primary}14;");
                rootVars.AppendLine($"    --brand-theme-primary-16: {a.Primary}29;");
                rootVars.AppendLine($"    --brand-theme-primary-70: {a.Primary}B2;");
                rootVars.AppendLine($"    --brand-theme-primary-0: {a.Primary}00;");
                rootVars.AppendLine($"    --brand-theme-accent-40: {a.Accent}66;");
                rootVars.AppendLine($"    --brand-theme-ui-base: {a.Primary};");
                rootVars.AppendLine($"    --brand-theme-ui-soft: {a.Light};");
                rootVars.AppendLine($"    --buttons-primary-surface-default: {a.Primary};");
                rootVars.AppendLine($"    --buttons-primary-surface-hover: {a.Light};");
                rootVars.AppendLine($"    --buttons-toggle-active-primary-surface: {a.Primary};");
                rootVars.AppendLine($"    --buttons-toggle-active-primary-hover: {a.Light};");
                rootVars.AppendLine($"    --continue-button-default-background: {a.Primary};");
                rootVars.AppendLine($"    --continue-button-default-background-hover: {a.PrimarySoft};");
                rootVars.AppendLine($"    --continue-button-default-background-secondary: {a.PrimarySoft};");
                rootVars.AppendLine($"    --continue-button-default-border: {a.Accent};");
                rootVars.AppendLine($"    --continue-button-default-grad-l: {a.Primary};");
                rootVars.AppendLine($"    --continue-button-default-grad-r: {a.Primary}00;");
                rootVars.AppendLine($"    --continue-button-standard-surface-gradient-l: {a.Primary};");
                rootVars.AppendLine($"    --continue-button-standard-surface-gradient-r: {a.Primary}00;");
                rootVars.AppendLine($"    --continue-button-standard-surface-hover-gradient-l: {a.Light};");
                rootVars.AppendLine($"    --continue-button-standard-surface-hover-gradient-r: {a.Light}00;");
                rootVars.AppendLine($"    --theme-core-primary-surface-default: {a.Primary};");
                rootVars.AppendLine($"    --theme-core-primary-surface-hover: {a.Light};");
                rootVars.AppendLine($"    --data-progress-indicator-foreground: {a.Accent};");
                rootVars.AppendLine($"    --data-tables-background-selected: {a.Accent}4D;");
                rootVars.AppendLine($"    --layout-modules-tiles-heading: {a.Accent};");
                rootVars.AppendLine($"    --layout-modules-tiles-interaction-border-color: {a.Accent}1F;");
                rootVars.AppendLine($"    --layout-modules-tiles-title-color: {a.Tint120};");
                rootVars.AppendLine($"    --accessibility-focus: {a.Tint120};");
                rootVars.AppendLine($"    --controller-focus-border-colour: {a.Accent};");
                rootVars.AppendLine($"    --communication-accessibility-focus: {a.Accent};");
                rootVars.AppendLine($"    --communication-feedback-information: {a.Accent};");
                rootVars.AppendLine($"    --communication-player-on-loan: {a.Accent};");
                rootVars.AppendLine($"    --interaction-base-surface-icon-surface-hover: {a.Accent}33;");
                rootVars.AppendLine($"    --internal-_text-theme: {a.Tint120};");
                rootVars.AppendLine($"    --internal-design-system-surface-variant-frame: {a.Accent};");
                rootVars.AppendLine($"    --colours-brand-primary-08: {a.Primary}14;");
                rootVars.AppendLine($"    --colours-brand-tints-twilight-120: {a.Light};");
                rootVars.AppendLine($"    --colours-brand-highlight-pink: {a.Accent};");
                rootVars.AppendLine($"    --colours-brand-highlight-pink-base: {a.Tint120};");
                rootVars.AppendLine($"    --colours-brand-highlight-pink-40: {a.Accent}66;");
                rootVars.AppendLine($"    --colours-brand-foundation-horizon: {a.Accent};");
                rootVars.AppendLine($"    --colours-brand-foundation-horizon-base: {a.Accent};");
                rootVars.AppendLine($"    --colours-brand-foundation-horizon-base-20: {a.Accent}33;");
                rootVars.AppendLine($"    --colours-brand-foundation-horizon-soft: {a.Tint120};");
                rootVars.AppendLine($"    --colours-brand-foundation-twilight: {a.Primary};");
                rootVars.AppendLine($"    --colours-brand-foundation-twilight-soft: {a.Light};");
                rootVars.AppendLine($"    --colours-brand-foundation-horizon-base-soft: {a.HorizonSoft};");
                rootVars.AppendLine($"    --colours-brand-foundation-cloud: {a.Cloud};");
                rootVars.AppendLine($"    --colours-brand-tints-horizon-120: {a.Tint120};");
                rootVars.AppendLine($"    --colours-brand-tints-horizon-alpha-8: {a.Accent}18;");
                rootVars.AppendLine($"    --colours-brand-tints-horizon-alpha-20: {a.Accent}33;");
                rootVars.AppendLine($"    --colours-brand-fm25-lilac: {a.Accent};");
                rootVars.AppendLine($"    --colours-brand-fm25twlight-light: {a.Primary};");
                rootVars.AppendLine($"    --horizon-alpha-8: {a.Accent}18;");
                rootVars.AppendLine($"    --horizon-alpha-16: {a.Accent}29;");
                rootVars.AppendLine($"    --horizon-alpha-35: {a.Accent}59;");
                rootVars.AppendLine($"    --contract-negotiation-neutral-background: {a.Accent}33;");
                rootVars.AppendLine($"    --notificationmessagesstatus-actions-default-gradient-end: {a.Primary}B2;");
                rootVars.AppendLine($"    --notificationmessagesstatus-actions-default-gradient-start: {a.Primary}00;");
                rootVars.AppendLine($"    --global-text-primary-mens: {a.HorizonSoft};");
                rootVars.AppendLine($"    --global-text-men-primary: {a.HorizonSoft};");
                rootVars.AppendLine($"    --layout-ui-cell-focus-mens-normal-text: {a.HorizonSoft};");
                rootVars.AppendLine($"    --status-mens-normal-text: {a.HorizonSoft};");
                rootVars.AppendLine($"    --layout-surfaces-breadcrumb-divider-active: {a.Accent};");
            }

            // 1c. Text contrast
            if (Config.TextContrast == 1)
            {
                rootVars.AppendLine("    --global-text-secondary: #CAC4B8;");
                rootVars.AppendLine("    --colours-text-secondary: #CAC4B8;");
            }
            else if (Config.TextContrast == 2)
            {
                rootVars.AppendLine("    --global-text-secondary: #EAE4D7;");
                rootVars.AppendLine("    --colours-text-secondary: #EAE4D7;");
            }

            // 1d. Card & Button border radius
            if (Config.CardRadius != "default")
            {
                string rpx = Config.CardRadius == "sharp" ? "2px" : (Config.CardRadius == "medium" ? "6px" : "10px");
                string bpx = Config.CardRadius == "sharp" ? "2px" : (Config.CardRadius == "medium" ? "5px" : "8px");
                rootVars.AppendLine($"    --layout-surfaces-border-radius: {rpx};");
                rootVars.AppendLine($"    --layout-modules-block-radius: {rpx};");
                rootVars.AppendLine($"    --layout-modules-tiles-border-radius: {rpx};");
                rootVars.AppendLine($"    --global-radius-regular: {rpx};");
                rootVars.AppendLine($"    --global-radius-large: {rpx};");
                rootVars.AppendLine($"    --global-radius-small: {bpx};");
                rootVars.AppendLine($"    --interaction-global-radius-lg: {bpx};");
                rootVars.AppendLine($"    --interaction-global-radius-md: {bpx};");
                rootVars.AppendLine($"    --buttons-global-radius-regular: {bpx};");
                rootVars.AppendLine($"    --buttons-global-radius-small: {bpx};");
                rootVars.AppendLine($"    --interaction-input-field-border-radius-regular: {bpx};");
                rootVars.AppendLine($"    --interaction-input-field-border-radius-small: {bpx};");
            }

            // 1e. Tile & Table density spacing variable
            if (Config.TableDensity == 0)
            {
                rootVars.AppendLine("    --spacing-padding-tiles: 6px;");
            }
            else if (Config.TableDensity == 2)
            {
                rootVars.AppendLine("    --spacing-padding-tiles: 18px;");
            }

            // 1f. Fast UI transition variables (actually used across all FM27 & Jonukas transitions!)
            if (Config.FastUi == 1)
            {
                rootVars.AppendLine("    --transition-01: 0.02s;");
                rootVars.AppendLine("    --transition-015: 0.02s;");
                rootVars.AppendLine("    --transition-018: 0.03s;");
                rootVars.AppendLine("    --transition-02: 0.03s;");
                rootVars.AppendLine("    --transition-025: 0.04s;");
                rootVars.AppendLine("    --transition-03: 0.04s;");
            }
            else if (Config.FastUi == 2)
            {
                rootVars.AppendLine("    --transition-01: 0s;");
                rootVars.AppendLine("    --transition-015: 0s;");
                rootVars.AppendLine("    --transition-018: 0s;");
                rootVars.AppendLine("    --transition-02: 0s;");
                rootVars.AppendLine("    --transition-025: 0s;");
                rootVars.AppendLine("    --transition-03: 0s;");
            }

            // 1g. Tactics 5-line palette
            if (Config.TacticsPalette != "default")
            {
                if (Config.TacticsPalette == "vibrant")
                {
                    rootVars.AppendLine("    --colours-tactics-goalkeeper-foreground: #F0B429;");
                    rootVars.AppendLine("    --colours-tactics-defender-foreground: #14B8A6;");
                    rootVars.AppendLine("    --colours-tactics-defensive-midfield-foreground: #22C55E;");
                    rootVars.AppendLine("    --colours-tactics-midfield-foreground: #3B82F6;");
                    rootVars.AppendLine("    --colours-tactics-attacking-midfield-foreground: #C084FC;");
                    rootVars.AppendLine("    --colours-tactics-striker-foreground: #F43F5E;");
                }
                else if (Config.TacticsPalette == "classic")
                {
                    rootVars.AppendLine("    --colours-tactics-goalkeeper-foreground: #D4A017;");
                    rootVars.AppendLine("    --colours-tactics-defender-foreground: #2B7CD3;");
                    rootVars.AppendLine("    --colours-tactics-defensive-midfield-foreground: #1E9E6E;");
                    rootVars.AppendLine("    --colours-tactics-midfield-foreground: #38A169;");
                    rootVars.AppendLine("    --colours-tactics-attacking-midfield-foreground: #DD6B20;");
                    rootVars.AppendLine("    --colours-tactics-striker-foreground: #E53E3E;");
                }
                else if (Config.TacticsPalette == "pastel")
                {
                    rootVars.AppendLine("    --colours-tactics-goalkeeper-foreground: #B8B2A6;");
                    rootVars.AppendLine("    --colours-tactics-defender-foreground: #68B5B0;");
                    rootVars.AppendLine("    --colours-tactics-defensive-midfield-foreground: #6EC28E;");
                    rootVars.AppendLine("    --colours-tactics-midfield-foreground: #7BA7DC;");
                    rootVars.AppendLine("    --colours-tactics-attacking-midfield-foreground: #B491D6;");
                    rootVars.AppendLine("    --colours-tactics-striker-foreground: #DC8290;");
                }
            }

            if (rootVars.Length > 0)
            {
                sb.AppendLine(":root {");
                sb.Append(rootVars.ToString());
                sb.AppendLine("}");
            }

            // 2. Explicit Split-Font Heading rules (overrides Jonukas slot-500 heading rules!)
            if (!string.IsNullOrEmpty(headingRel700))
            {
                sb.AppendLine($".heading-lg, .heading-xl, .heading-xxl, .heading-large-22px, .heading-regular-18px, .heading-small-16px, .heading-md, .heading-sm, #newsHeadlineText, #newsHeadlineText.news-tile-header, .title-link-primary-text, .tile-title-color, #MainNav SIButton .portal-text, #MainNav SIButton #text.portal-text, #continue-button SIText#text {{ -unity-font-definition: url(\"{headingRel700}\"); }}");
            }

            // 3. Explicit Accent rules overriding Jonukas hardcoded blue hex rules
            if (Config.AccentId != "default")
            {
                var a = GetActiveAccent();
                sb.AppendLine($".buttons-button-primary-default .sigradient {{ --start-colour: {a.Primary}; --end-colour: {a.Primary}; }}");
                sb.AppendLine($".buttons-button-primary-default:hover .sigradient {{ --start-colour: {a.PrimarySoft}; --end-colour: {a.Light}; }}");
                sb.AppendLine($".streamed-table-cell-selector .cell--selected {{ background-color: {a.Accent}40; color: {a.Accent}; }}");
                sb.AppendLine($".si-radial-menu {{ --highlight-colour-transparent: {a.Accent}A6; }}");
                sb.AppendLine($".ribbon__button {{ border-color: {a.Cloud}80; }}");
                sb.AppendLine($".border-bottom-color-violet {{ border-bottom-color: {a.Accent}; }}");
                sb.AppendLine($".data_display-selection-button-property-default-active, .filter-tags-property:active, .tab-button-segmented-selected, .filter-tags-property-selected, .group-heading-highlighted-true, .inputs-hybrid-task_switch_button_alt-regular--status-none:checked, .ios-interactions-property-1-compact-speakto, .position--filled--selected .data_display-names-overview-pitch-indicator-regular-spacing-wide .text-container {{ background-color: {a.Primary}; }}");
                sb.AppendLine($".inputs-squad-planner-data-point-small-type-position-mode-mixed-active-true {{ background-color: {a.Primary}F2; }}");
                sb.AppendLine($".navigation-tab-portal-default-active-false .portal-image {{ -unity-background-image-tint-color: {a.Cloud}A6; }}");
                sb.AppendLine($".shuffle-draft-continue-button-waiting .continue-button---gradient, .shuffle-draft-continue-button-paused .continue-button---gradient {{ --start-colour: {a.Primary}; --end-colour: {a.Primary}; }}");
                sb.AppendLine($".shuffle-draft-player-tile--you-drafted .data_display-draft-player-selection-label {{ background-color: {a.Primary}52; }}");
                sb.AppendLine($".progress-timeline-value, .progress-timeline-handle, .data_display-graph-progress_timeline-progress_indicator {{ -unity-background-image-tint-color: {a.Accent}; }}");
            }

            // 4. Background / Surface Mode (uses url("_blank.png") + transparent tint to reliably replace skin textures!)
            if (Config.BgMode != "default")
            {
                const string bgSel = ".base-layer-content, .main-navigation-overview-container, #Card-frame > #Header, #Card-frame > #GridSafeArea, .entity-background-header > .sigradient > *";
                if (Config.BgMode == "oled")
                {
                    sb.AppendLine($"{bgSel} {{ background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #0A0B0D; }}");
                    sb.AppendLine("#MainNav > SISafeAreaElement { background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #07080A; }");
                }
                else if (Config.BgMode == "charcoal")
                {
                    sb.AppendLine($"{bgSel} {{ background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #1A1C20; }}");
                    sb.AppendLine("#MainNav > SISafeAreaElement { background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #14161A; }");
                }
                else if (Config.BgMode == "midnight")
                {
                    sb.AppendLine($"{bgSel} {{ background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #0F1826; }}");
                    sb.AppendLine("#MainNav > SISafeAreaElement { background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #0B121D; }");
                }
                else if (Config.BgMode.StartsWith("img:", StringComparison.OrdinalIgnoreCase))
                {
                    string fn = Config.BgMode.Substring(4).Replace("\\", "/").Replace("\"", "");
                    int tintVal = Mathf.Clamp(Mathf.RoundToInt(255f * (Config.BgDimPercent / 100f)), 40, 255);
                    string tintHex = $"#{tintVal:X2}{tintVal:X2}{tintVal:X2}";
                    sb.AppendLine($"{bgSel} {{");
                    sb.AppendLine($"    background-image: url(\"backgrounds/{fn}\");");
                    sb.AppendLine("    background-color: #0E1014;");
                    sb.AppendLine("    -unity-background-scale-mode: scale-and-crop;");
                    sb.AppendLine($"    -unity-background-image-tint-color: {tintHex};");
                    sb.AppendLine("}");
                    sb.AppendLine("#MainNav > SISafeAreaElement { background-image: url(\"_blank.png\"); -unity-background-image-tint-color: #00000000; background-color: #0E1014D8; }");
                }
            }

            // 5. Card Surface / Opacity (replaces Jonukas paper texture cleanly via _blank.png!)
            if (Config.CardStyle != "default")
            {
                const string cardSel = ".layout-tile-interaction-button-background.layout-tile-interaction-button, .border-color-layout-modules-block-border-colour, .siblock-border, .block-border-only, .layout-block-base-container, .frame-panel-squad, .message-container-frame, .figma-base-card-template-inner-frame, .recruitment-player-search-foldout-bar, .messages-tile-background #Messages, .notifications-modal-dialog-default-default, .notifications--notifications-modal-dialog-default-default, .notifications-modal-large-default-default, .notifications--notifications-modal-large-default-default, .sitooltip";
                const string cardHoverSel = ".layout-tile-interaction-button-background.layout-tile-interaction-button:hover, .layout-tile-interaction-button-background.layout-tile-interaction-button:active:enabled, .recruitment-player-search-foldout-bar:hover";
                if (Config.CardStyle == "solid")
                {
                    sb.AppendLine($"{cardSel} {{ background-image: url(\"_blank.png\"); -unity-slice-left: 0; -unity-slice-right: 0; -unity-slice-top: 0; -unity-slice-bottom: 0; -unity-background-image-tint-color: #00000000; background-color: #18181BF5; border-width: 1px; border-color: #FFFFFF14; }}");
                    sb.AppendLine($"{cardHoverSel} {{ background-color: #202126F5; border-color: #FFFFFF26; -unity-background-image-tint-color: #00000000; }}");
                }
                else if (Config.CardStyle == "glass")
                {
                    sb.AppendLine($"{cardSel} {{ background-image: url(\"_blank.png\"); -unity-slice-left: 0; -unity-slice-right: 0; -unity-slice-top: 0; -unity-slice-bottom: 0; -unity-background-image-tint-color: #00000000; background-color: #14161AD1; border-width: 1px; border-color: #FFFFFF1F; }}");
                    sb.AppendLine($"{cardHoverSel} {{ background-color: #1C1F25DB; border-color: #FFFFFF30; -unity-background-image-tint-color: #00000000; }}");
                }
                else if (Config.CardStyle == "translucent")
                {
                    sb.AppendLine($"{cardSel} {{ background-image: url(\"_blank.png\"); -unity-slice-left: 0; -unity-slice-right: 0; -unity-slice-top: 0; -unity-slice-bottom: 0; -unity-background-image-tint-color: #00000000; background-color: #101216AD; border-width: 1px; border-color: #FFFFFF29; }}");
                    sb.AppendLine($"{cardHoverSel} {{ background-color: #181B22BF; border-color: #FFFFFF3B; -unity-background-image-tint-color: #00000000; }}");
                }
                // Keep nested blocks inside cards clean (avoid double dark overlay/borders)
                sb.AppendLine(".layout-tile-interaction-button-background .border-color-layout-modules-block-border-colour, .layout-tile-interaction-button-background .siblock-border, .layout-tile-interaction-button-background .block-border-only, .layout-tile-interaction-button-background .layout-block-base-container { background-color: #00000000; border-width: 0; }");
            }

            // 6. Card & Button Border Radius (covers ALL Jonukas border-radius: 0 overrides!)
            if (Config.CardRadius != "default")
            {
                string rpx = Config.CardRadius == "sharp" ? "2px" : (Config.CardRadius == "medium" ? "6px" : "10px");
                string bpx = Config.CardRadius == "sharp" ? "2px" : (Config.CardRadius == "medium" ? "5px" : "8px");
                sb.AppendLine($".layout-tile-base-container, .surfaces-card-tile-border, .border-radius-global-border, .border-radius-global-border-large, .border-radius-8, .border-radius-16, .border-radius-border-radius-radius-8, .border-radius-border-radius-radius-12, .border-color-layout-modules-block-border-colour, .siblock-border, .block-border-only, .layout-block-base-container, .frame-panel-squad, .message-container-frame, .figma-base-card-template-inner-frame, .layout-tile-interaction-button-background.layout-tile-interaction-button, .recruitment-player-search-foldout-bar, .sitooltip {{ border-radius: {rpx}; }}");
                sb.AppendLine($"SIButton.buttons-button-base-default, SIButton.buttons-button-primary-default, SIButton.buttons-button-secondary-default, .si-dropdown__selection-field {{ border-radius: {bpx}; }}");
            }

            // 7. Secondary Text Contrast
            if (Config.TextContrast == 1)
            {
                sb.AppendLine(".global-text-secondary, .secondary-text-colour, .cell-secondary-text, .news-item-footer, .news-item-footer SIText { color: #CAC4B8; }");
                sb.AppendLine("#SIText_headlinesubtitle { opacity: 0.86; }");
            }
            else if (Config.TextContrast == 2)
            {
                sb.AppendLine(".global-text-secondary, .secondary-text-colour, .cell-secondary-text, .news-item-footer, .news-item-footer SIText { color: #EAE4D7; }");
                sb.AppendLine("#SIText_headlinesubtitle { opacity: 0.98; }");
            }

            // 8. Tile & Table Density
            if (Config.TableDensity == 0)
            {
                sb.AppendLine(".streamed-table__cell .body-sm { font-size: 12.5px; }");
                sb.AppendLine(".streamed-table__cell { padding-top: 1px; padding-bottom: 1px; }");
                sb.AppendLine(".virtualised-list__item { padding-top: 1px; padding-bottom: 1px; }");
            }
            else if (Config.TableDensity == 2)
            {
                sb.AppendLine(".streamed-table__cell .body-sm { font-size: 14.5px; }");
                sb.AppendLine(".streamed-table__cell { padding-top: 4px; padding-bottom: 4px; }");
                sb.AppendLine(".virtualised-list__item { padding-top: 4px; padding-bottom: 4px; }");
            }

            // 9. Fast UI / No Fade Transitions
            if (Config.FastUi > 0)
            {
                string dur = Config.FastUi == 1 ? "0.03s" : "0s";
                sb.AppendLine($".panel-fade, .sipopup-container, .notification, .layout-tile-interaction-button, .navigation-tab-dropdown, .shortcuts-panel, .element-collapsed, .element-expanded, SIButton {{ transition-duration: {dur}; }}");
            }

            // 10. Letter Spacing (protect both FM27 UI & Font window and Jonukas Enhanced menu from global spacing!)
            if (Math.Abs(Config.LetterSpacing) >= 0.01f)
            {
                var px = Config.LetterSpacing.ToString("0.0", ic);
                sb.AppendLine($"SIText, Label {{ letter-spacing: {px}px; }}");
                sb.AppendLine(".vnfs-window Label, .vnfs-window SIText, #heft-farbprofile Label, #heft-farbprofile SIText { letter-spacing: 0px; }");
            }

            try
            {
                var loader = new FileSkinAssetLoader(null).Cast<ISkinAssetLoader>();
                var resolver = ConfinedSkinResolver.Create(Plugin.PluginDir, loader);
                var report = new USSDecoder.ReportBuilder();
                _themeSheet = USSDecoder.DecodeTextInternal(sb.ToString(), resolver, report);
                if (_themeSheet != null)
                {
                    _themeSheet.name = "vnfs:theme.uss";
                    _themeSheet.hideFlags = HideFlags.DontUnloadUnusedAsset;
                    _themeSheetKey = key;
                    SyncThemeSheetFonts(_themeSheet, targetBySlot);
                }
                try
                {
                    var built = report.Build();
                    var skippedList = built?.Skipped?.TryCast<Il2CppSystem.Collections.Generic.IReadOnlyCollection<string>>();
                    int skipped = skippedList != null ? skippedList.Count : 0;
                    Plugin.Logger?.LogInfo($"Compiled vnfs:theme.uss (applied={built?.AppliedRuleCount ?? 0}, skipped={skipped}).");
                    if (skipped > 0 && built?.Skipped != null)
                    {
                        for (int i = 0; i < Math.Min(skipped, 6); i++)
                            Plugin.Logger?.LogWarning($"  USS skipped[{i}]: {built.Skipped[i]}");
                    }
                }
                catch { }
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogWarning($"GetOrBuildThemeSheet error: {ex.Message}");
            }
            return _themeSheet;
        }

        private static string GetRelativeFontUrl(FontPreset preset, int weight)
        {
            if (preset == null) return null;
            var full = preset.GetPathForWeight(weight);
            if (string.IsNullOrEmpty(full) || !File.Exists(full)) return null;
            try
            {
                var rel = Path.GetRelativePath(Plugin.PluginDir, full).Replace('\\', '/');
                if (!rel.StartsWith("..")) return rel;
            }
            catch { }
            return $"fonts/{preset.Id}/{Path.GetFileName(full)}";
        }

        // Reuse cached slot FontAssets inside vnfs:theme.uss so split-heading rules inherit live scale/lineHeight & game fallbacks!
        private static void SyncThemeSheetFonts(StyleSheet sheet, Dictionary<int, FontAsset> targetBySlot)
        {
            if (sheet == null || targetBySlot == null || targetBySlot.Count == 0) return;
            try
            {
                var assets = sheet.assets;
                if (assets == null || assets.Length == 0) return;
                bool changed = false;
                for (int i = 0; i < assets.Length; i++)
                {
                    var fa = assets[i]?.TryCast<FontAsset>();
                    if (fa == null) continue;
                    int slot = DetectWeightFromString((fa.name ?? "") + " " + (fa.m_SourceFontFilePath ?? ""));
                    if (slot < 600) slot = 700;
                    if (targetBySlot.TryGetValue(slot, out var targetFa) && targetFa != null && fa.Pointer != targetFa.Pointer)
                    {
                        assets[i] = targetFa;
                        changed = true;
                    }
                }
                if (changed)
                {
                    sheet.assets = assets;
                    try { sheet.contentHash = unchecked(sheet.contentHash + 1); } catch { }
                    try { sheet.MarkAsChanged(); } catch { }
                    try { sheet.RequestRebuild(StyleSheet.RebuildOptions.Synchronous); } catch { }
                }
            }
            catch { }
        }

        // Lightweight O(1)-per-doc check called every tick so vnfs:theme.uss NEVER falls behind skin sheets!
        internal static void EnsureThemeSheetPinned()
        {
            try
            {
                var wantTheme = Config.HasAnyUssOverride();
                var theme = wantTheme ? GetOrBuildThemeSheet() : null;
                var docs = Resources.FindObjectsOfTypeAll(Il2CppType.Of<UIDocument>());
                foreach (var obj in docs)
                {
                    var doc = obj?.TryCast<UIDocument>();
                    if (doc == null) continue;
                    var root = doc.rootVisualElement;
                    if (root == null || root.panel == null) continue;

                    int count = root.styleSheets.count;
                    if (!wantTheme || theme == null)
                    {
                        bool removed = false;
                        for (int i = count - 1; i >= 0; i--)
                        {
                            var s = root.styleSheets[i];
                            if (s != null && (s.name == "vnfs:theme.uss" || s.name == "vnfs:tweaks.uss"))
                            {
                                root.styleSheets.Remove(s);
                                removed = true;
                            }
                        }
                        if (removed)
                        {
                            try { root.IncrementVersion(VersionChangeType.StyleSheet | VersionChangeType.Styles | VersionChangeType.Repaint); } catch { }
                        }
                        continue;
                    }

                    var last = count > 0 ? root.styleSheets[count - 1] : null;
                    if (last != null && last.Pointer == theme.Pointer)
                        continue;

                    for (int i = count - 1; i >= 0; i--)
                    {
                        var s = root.styleSheets[i];
                        if (s != null && (s.name == "vnfs:theme.uss" || s.name == "vnfs:tweaks.uss"))
                            root.styleSheets.Remove(s);
                    }
                    root.styleSheets.Add(theme);
                    try
                    {
                        root.IncrementVersion(
                            VersionChangeType.StyleSheet |
                            VersionChangeType.Styles |
                            VersionChangeType.Layout |
                            VersionChangeType.Repaint);
                        root.MarkDirtyRepaint();
                    }
                    catch { }
                }
            }
            catch { }
        }

        internal static int ApplyCurrentConfigLive(bool forceAllSheets = true, bool saveConfig = true)
        {
            ResolveActivePresets();
            if (BodyPreset == null) return 0;

            if (saveConfig)
                Config.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);

            if (forceAllSheets)
                SyncedSheetPointers.Clear();

            var targetBySlot = new Dictionary<int, FontAsset>();
            foreach (int slot in new[] { 400, 500, 600, 700 })
            {
                var preset = PresetForSlot(slot);
                int actualW = MapBoostedWeight(slot, Config.WeightBoost);
                var fa = GetOrCreateSlotFont(preset, slot, actualW);
                if (fa != null)
                {
                    ApplyLiveMetricsToFont(fa);
                    targetBySlot[slot] = fa;
                }
            }
            if (targetBySlot.Count == 0) return 0;

            int patchedSheets = 0;
            try
            {
                var allSheets = Resources.FindObjectsOfTypeAll(Il2CppType.Of<StyleSheet>());
                foreach (var obj in allSheets)
                {
                    var sheet = obj?.TryCast<StyleSheet>();
                    if (sheet == null) continue;
                    var sname = sheet.name ?? "";
                    if (sname.StartsWith("vnfs:")) continue;
                    if (!forceAllSheets && SyncedSheetPointers.Contains(sheet.Pointer))
                        continue;

                    bool sheetChanged = false;
                    var assets = sheet.assets;
                    if (assets != null && assets.Length > 0)
                    {
                        for (int i = 0; i < assets.Length; i++)
                        {
                            var item = assets[i];
                            if (item == null) continue;
                            var fa = item.TryCast<FontAsset>();
                            if (fa == null) continue;

                            int slot = ClassifyFontAsset(fa);
                            if (slot == 0) continue;

                            if (targetBySlot.TryGetValue(slot, out var targetFa) && targetFa != null)
                            {
                                if (fa.Pointer != targetFa.Pointer)
                                {
                                    assets[i] = targetFa;
                                    sheetChanged = true;
                                }
                                else if (forceAllSheets)
                                {
                                    sheetChanged = true;
                                }
                            }
                        }

                        if (sheetChanged)
                        {
                            sheet.assets = assets;
                            try { sheet.contentHash = unchecked(sheet.contentHash + 1); } catch { }
                            try { sheet.MarkAsChanged(); } catch { }
                            try { sheet.RequestRebuild(StyleSheet.RebuildOptions.Synchronous); } catch { }
                            patchedSheets++;
                        }
                    }

                    SyncedSheetPointers.Add(sheet.Pointer);
                }
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogError($"ApplyCurrentConfigLive StyleSheet scan error: {ex}");
            }

            if (patchedSheets > 0 || forceAllSheets)
            {
                try { StylesheetManager.GetClearStyleCacheMethod()?.Invoke(); } catch { }
                try { FontUpdateQueue.Flush(); } catch { }

                foreach (var fa in targetBySlot.Values)
                {
                    try { TextEventManager.ON_FONT_PROPERTY_CHANGED(true, fa); } catch { }
                }

                RefreshAllUIDocuments(targetBySlot);
            }

            if (forceAllSheets || patchedSheets > 0)
            {
                Plugin.Logger?.LogInfo($"Applied v3 config: font={ActiveSummaryShort()} accent={Config.AccentId} bg={Config.BgMode} card={Config.CardStyle} radius={Config.CardRadius} fast={Config.FastUi} -> {patchedSheets} sheets.");
            }
            return patchedSheets;
        }

        private static void RefreshAllUIDocuments(Dictionary<int, FontAsset> targetBySlot)
        {
            try
            {
                var nudge = GetNudgeSheet();
                var theme = GetOrBuildThemeSheet(targetBySlot);
                var docs = Resources.FindObjectsOfTypeAll(Il2CppType.Of<UIDocument>());

                foreach (var obj in docs)
                {
                    var doc = obj?.TryCast<UIDocument>();
                    if (doc == null) continue;
                    var root = doc.rootVisualElement;
                    if (root == null || root.panel == null) continue;

                    // Sync dynamic theme stylesheet on root (placed LAST so it overrides Jonukas variables/rules cleanly!)
                    try
                    {
                        for (int i = root.styleSheets.count - 1; i >= 0; i--)
                        {
                            var s = root.styleSheets[i];
                            if (s != null && (s.name == "vnfs:theme.uss" || s.name == "vnfs:tweaks.uss"))
                                root.styleSheets.Remove(s);
                        }
                        if (theme != null)
                            root.styleSheets.Add(theme);
                    }
                    catch { }

                    UpdateInlineFontsRecursive(root, targetBySlot);
                    MarkTextElementsDirtyRecursive(root);

                    if (nudge != null)
                    {
                        try
                        {
                            root.styleSheets.Add(nudge);
                            root.styleSheets.Remove(nudge);
                        }
                        catch { }
                    }

                    try
                    {
                        root.IncrementVersion(
                            VersionChangeType.StyleSheet |
                            VersionChangeType.Styles |
                            VersionChangeType.Layout |
                            VersionChangeType.Repaint);
                    }
                    catch { }
                    try { root.MarkDirtyRepaint(); } catch { }
                    try { FontSwitcherUI.SyncJonukasPanelStyle(root); } catch { }
                }
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogWarning($"RefreshAllUIDocuments error: {ex.Message}");
            }
        }

        private static void MarkTextElementsDirtyRecursive(VisualElement el)
        {
            if (el == null) return;
            try
            {
                if (el.ClassListContains("vnfs-window") || el.ClassListContains("vnfs-keep-font"))
                    return;

                var te = el.TryCast<UnityEngine.UIElements.TextElement>();
                if (te != null)
                {
                    te.IncrementVersion(VersionChangeType.Layout | VersionChangeType.Repaint);
                }

                int count = el.childCount;
                for (int i = 0; i < count; i++)
                    MarkTextElementsDirtyRecursive(el[i]);
            }
            catch { }
        }

        private static void UpdateInlineFontsRecursive(VisualElement el, Dictionary<int, FontAsset> targetBySlot)
        {
            if (el == null) return;
            try
            {
                if (el.ClassListContains("vnfs-keep-font"))
                    return;

                var sfd = el.style.unityFontDefinition;
                if (sfd.keyword == StyleKeyword.Undefined)
                {
                    var fa = sfd.value.fontAsset;
                    if (fa != null)
                    {
                        int slot = ClassifyFontAsset(fa);
                        if (slot != 0 && targetBySlot.TryGetValue(slot, out var targetFa) && targetFa != null && fa.Pointer != targetFa.Pointer)
                            el.style.unityFontDefinition = new StyleFontDefinition(targetFa);
                    }
                }

                int count = el.childCount;
                for (int i = 0; i < count; i++)
                    UpdateInlineFontsRecursive(el[i], targetBySlot);
            }
            catch { }
        }
    }

    internal static class FontSwitcherUI
    {
        private const string TopButtonName = "vnfs-topbtn";
        private const string WindowName = "vnfs-floating-window";
        private const string MenuItemName = "vnfs-settings-menu-item";
        private const string PrefsBarName = "vnfs-prefs-bar";
        private const string JonukasPanelName = "heft-farbprofile";
        private const string JonukasHeadName = "vnfs-hf-head";

        private static VisualElement _topButton;
        private static VisualElement _window;
        private static Label _statusLabel;
        private static Label _prefsCurrentLabel;
        private static Label _menuCurrentLabel;
        private static StyleSheet _uiSheet;
        private static string _uiSheetAccent = "";
        private static StyleSheet _jonukasSheet;
        private static string _jonukasSheetAccent = "";
        private static bool _jonukasPatched;
        private static int _jonukasPatchAttempts;
        private static FieldInfo _jonukasPanelField;
        private static MethodInfo _jonukasApplyLookMethod;
        private static Texture2D _iconTexture;

        private static int _activeTab = 0;          // 0 = Phông chữ, 1 = Giao diện, 2 = Tinh chỉnh
        private static bool _editingHeading = true;
        private static ScrollView _activeScroll;
        private static readonly Vector2[] _savedScrollByTab = new Vector2[3];

        private static readonly List<object> _persistentHandlers = new List<object>();
        private static readonly List<object> _windowHandlers = new List<object>();

        private static IntPtr _menuSeenPtr = IntPtr.Zero;
        private static long _menuSeenAtMs = 0;
        private static long _lastToggleMs = 0;

        private static bool _hotkeyWasDown;
        private static bool _escWasDown;
        private static long _nextUiTickMs;
        private static long _nextSheetSyncMs;
        private static bool _initialSyncDone;

        private const string PanelUssTemplate = @"
.vnfs-topbtn {
    width: 34px;
    min-width: 34px;
    flex-shrink: 0;
    align-self: stretch;
    justify-content: center;
    align-items: center;
    border-radius: 4px;
}
.vnfs-topbtn:hover {
    background-color: rgba(255, 255, 255, 0.10);
}
.vnfs-topbtn-icon {
    width: 24px;
    height: 24px;
}
.vnfs-topbtn-layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 24px;
    height: 24px;
}
.vnfs-topbtn:hover .vnfs-topbtn-icon {
    opacity: 0.72;
}

.vnfs-window {
    position: absolute;
    width: 610px;
    max-height: 820px;
    background-color: #211f1d;
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.28);
    border-radius: 10px;
    padding: 14px 18px 14px 18px;
    color: #ece6d9;
}
.vnfs-window Label {
    margin: 0;
    padding: 0;
    min-height: 0;
}
.vnfs-header {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
    padding-bottom: 10px;
    border-bottom-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
}
.vnfs-header-left {
    flex-direction: row;
    align-items: center;
    flex-shrink: 1;
}
.vnfs-grip-grid {
    flex-direction: row;
    align-items: center;
    justify-content: center;
    margin-right: 9px;
    flex-shrink: 0;
}
.vnfs-grip-col {
    flex-direction: column;
    margin-right: 2px;
}
.vnfs-grip-dot {
    width: 3px;
    height: 3px;
    border-radius: 2px;
    background-color: #8f887c;
    margin-bottom: 2px;
}
.vnfs-title {
    font-size: 19px;
    color: #f3ede0;
    padding: 0;
    margin: 0;
    white-space: nowrap;
}
.vnfs-ver {
    font-size: 11px;
    color: __ACCENT__;
    background-color: rgba(255, 255, 255, 0.06);
    border-width: 1px;
    border-color: __ACCENT_40__;
    padding: 2px 7px;
    border-radius: 4px;
    margin-left: 8px;
    white-space: nowrap;
    flex-shrink: 0;
}
.vnfs-close {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    flex-shrink: 0;
    justify-content: center;
    align-items: center;
    background-color: rgba(255, 255, 255, 0.08);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.16);
}
.vnfs-close:hover {
    background-color: rgba(235, 95, 85, 0.34);
    border-color: rgba(235, 95, 85, 0.72);
}
.vnfs-close-txt {
    font-size: 18px;
    color: #f3ede0;
    -unity-text-align: middle-center;
    padding: 0;
    margin: 0;
}

.vnfs-tabs {
    flex-direction: row;
    flex-shrink: 0;
    margin-top: 10px;
    margin-bottom: 10px;
    background-color: rgba(0, 0, 0, 0.30);
    border-radius: 7px;
    padding: 3px;
}
.vnfs-tab {
    flex-grow: 1;
    flex-basis: 0;
    height: 30px;
    border-radius: 5px;
    justify-content: center;
    align-items: center;
}
.vnfs-tab:hover {
    background-color: rgba(255, 255, 255, 0.06);
}
.vnfs-tab-on {
    background-color: __ACCENT_22__;
    border-width: 1px;
    border-color: __ACCENT_65__;
}
.vnfs-tab-txt {
    font-size: 13px;
    color: #c7bfb2;
    padding: 0;
    margin: 0;
    white-space: nowrap;
    -unity-text-align: middle-center;
}
.vnfs-tab-on .vnfs-tab-txt {
    color: #f3ede0;
}

.vnfs-seg-row {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    flex-shrink: 0;
    width: 100%;
    margin-bottom: 6px;
}
.vnfs-pill {
    height: 28px;
    padding: 0 11px;
    margin-left: 5px;
    margin-right: 0;
    margin-top: 0;
    margin-bottom: 0;
    border-radius: 5px;
    background-color: rgba(255, 255, 255, 0.06);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.16);
    justify-content: center;
    align-items: center;
    flex-shrink: 0;
}
.vnfs-wrap-pill {
    margin-left: 0;
    margin-right: 6px;
    margin-bottom: 6px;
}
.vnfs-pill:hover {
    background-color: __ACCENT_16__;
    border-color: __ACCENT_55__;
}
.vnfs-pill-on {
    background-color: __ACCENT_24__;
    border-color: __ACCENT__;
}
.vnfs-pill-txt {
    font-size: 12px;
    color: #d6cec0;
    padding: 0;
    margin: 0;
    white-space: nowrap;
    -unity-text-align: middle-center;
}
.vnfs-pill-on .vnfs-pill-txt {
    color: #ffffff;
}

.vnfs-swatch-row {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    width: 100%;
    flex-shrink: 0;
    margin-top: 6px;
    margin-bottom: 0;
}
.vnfs-swatch-pill {
    flex-direction: row;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    margin-right: 6px;
    margin-bottom: 6px;
    border-radius: 5px;
    background-color: rgba(255, 255, 255, 0.05);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.16);
    flex-shrink: 0;
}
.vnfs-swatch-pill:hover {
    background-color: rgba(255, 255, 255, 0.10);
}
.vnfs-swatch-pill-on {
    background-color: __ACCENT_22__;
    border-color: __ACCENT__;
}
.vnfs-swatch-dot {
    width: 11px;
    height: 11px;
    border-radius: 6px;
    margin-right: 6px;
    border-width: 1px;
    border-color: rgba(255, 255, 255, 0.45);
    flex-shrink: 0;
}

.vnfs-livebox {
    padding: 10px 12px;
    margin-bottom: 8px;
    background-color: rgba(0, 0, 0, 0.30);
    border-width: 1px;
    border-color: __ACCENT_40__;
    border-radius: 9px;
    flex-shrink: 0;
}
.vnfs-livebox-head {
    font-size: 15px;
    -unity-font-style: bold;
    color: #f4f1ea;
    margin: 0 0 4px 0;
    padding: 0;
}
.vnfs-livebox-body {
    font-size: 12px;
    color: rgba(215, 220, 232, 0.80);
    margin: 0;
    padding: 0;
    white-space: normal;
}

.vnfs-scroll {
    max-height: 540px;
    flex-shrink: 1;
}
.vnfs-card {
    flex-direction: column;
    flex-shrink: 0;
    padding: 12px 14px;
    margin-bottom: 8px;
    background-color: rgba(255, 255, 255, 0.035);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.11);
    border-radius: 10px;
}
.vnfs-card:hover {
    background-color: rgba(255, 255, 255, 0.06);
    border-color: rgba(236, 230, 217, 0.22);
}
.vnfs-card-active {
    background-color: __ACCENT_14__;
    border-width: 1.5px;
    border-color: __ACCENT__;
}
.vnfs-card-active:hover {
    background-color: __ACCENT_18__;
    border-color: __ACCENT__;
}
.vnfs-card-top {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    min-height: 22px;
    margin-bottom: 5px;
    flex-shrink: 0;
}
.vnfs-card-left {
    flex-direction: row;
    align-items: center;
    flex-grow: 1;
    flex-shrink: 1;
    margin-right: 8px;
    overflow: hidden;
}
.vnfs-dot {
    width: 14px;
    height: 14px;
    border-radius: 7px;
    border-width: 1.5px;
    border-color: rgba(236, 230, 217, 0.36);
    background-color: rgba(0, 0, 0, 0.22);
    margin-right: 10px;
    flex-shrink: 0;
    justify-content: center;
    align-items: center;
}
.vnfs-dot-on {
    border-color: __ACCENT__;
    background-color: __ACCENT_22__;
}
.vnfs-dot-inner {
    width: 6px;
    height: 6px;
    border-radius: 3px;
    background-color: __ACCENT__;
}
.vnfs-card-name {
    font-size: 15px;
    -unity-font-style: bold;
    -unity-text-align: middle-left;
    color: #f4f1ea;
    padding: 0;
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 1;
}
.vnfs-badges {
    flex-direction: row;
    align-items: center;
    flex-shrink: 0;
}
.vnfs-badge {
    font-size: 10px;
    -unity-font-style: bold;
    -unity-text-align: middle-center;
    letter-spacing: 0.5px;
    color: #16181a;
    background-color: __ACCENT__;
    padding: 2px 9px;
    border-radius: 999px;
    margin-top: 0;
    margin-right: 0;
    margin-bottom: 0;
    margin-left: 6px;
    flex-shrink: 0;
}
.vnfs-badge-alt {
    background-color: #c2d1e5;
    color: #14181f;
}
.vnfs-card-desc {
    font-size: 11.5px;
    -unity-text-align: upper-left;
    color: rgba(215, 220, 232, 0.72);
    margin-top: 2px;
    margin-right: 0;
    margin-bottom: 8px;
    margin-left: 24px;
    padding: 0;
    white-space: normal;
    flex-shrink: 0;
}
.vnfs-preview {
    font-size: 12.5px;
    -unity-text-align: middle-left;
    color: rgba(240, 244, 250, 0.92);
    margin-top: 0;
    margin-right: 0;
    margin-bottom: 0;
    margin-left: 24px;
    padding: 7px 11px;
    min-height: 32px;
    background-color: rgba(0, 0, 0, 0.28);
    border-width: 1px;
    border-color: rgba(255, 255, 255, 0.05);
    border-radius: 7px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 0;
}

.vnfs-section-lbl {
    font-size: 11px;
    color: #9e9689;
    letter-spacing: 1px;
    margin: 6px 0 5px 2px;
    flex-shrink: 0;
}
.vnfs-group {
    background-color: rgba(255, 255, 255, 0.03);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
    border-radius: 8px;
    padding: 4px 12px;
    margin-bottom: 10px;
    flex-shrink: 0;
}
.vnfs-set-row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
    min-height: 40px;
    padding: 6px 0;
    border-top-width: 1px;
    border-color: rgba(236, 230, 217, 0.09);
}
.vnfs-set-row-col {
    flex-direction: column;
    align-items: stretch;
    flex-shrink: 0;
    padding: 8px 0 4px 0;
    border-top-width: 1px;
    border-color: rgba(236, 230, 217, 0.09);
}
.vnfs-set-row-first {
    border-top-width: 0;
}
.vnfs-set-label {
    font-size: 13px;
    color: #e6dfd1;
    flex-shrink: 1;
    margin-right: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.vnfs-set-label-wrap {
    font-size: 13px;
    color: #e6dfd1;
    white-space: normal;
    flex-shrink: 0;
}
.vnfs-set-sub {
    font-size: 11px;
    color: #958d81;
    margin-top: 2px;
    margin-bottom: 4px;
    white-space: normal;
    flex-shrink: 0;
}
.vnfs-set-ctrl {
    flex-direction: row;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: nowrap;
    flex-shrink: 0;
}
.vnfs-step-btn {
    width: 28px;
    height: 28px;
    border-radius: 5px;
    background-color: rgba(255, 255, 255, 0.08);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.20);
    justify-content: center;
    align-items: center;
    flex-shrink: 0;
}
.vnfs-step-btn:hover {
    background-color: __ACCENT_22__;
    border-color: __ACCENT__;
}
.vnfs-step-val {
    min-width: 52px;
    font-size: 14px;
    color: __ACCENT__;
    -unity-text-align: middle-center;
    margin: 0 4px;
    white-space: nowrap;
    flex-shrink: 0;
}

.vnfs-footer {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
    margin-top: 8px;
    padding-top: 9px;
    border-top-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
}
.vnfs-status {
    font-size: 12px;
    color: #9ed2b0;
    flex-shrink: 1;
    margin-right: 8px;
    white-space: normal;
}
.vnfs-footer-btns {
    flex-direction: row;
    align-items: center;
    flex-shrink: 0;
}
.vnfs-btn {
    height: 30px;
    padding: 0 12px;
    margin-left: 6px;
    border-radius: 6px;
    background-color: rgba(255, 255, 255, 0.09);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.22);
    justify-content: center;
    align-items: center;
    flex-shrink: 0;
}
.vnfs-btn:hover {
    background-color: __ACCENT_22__;
    border-color: __ACCENT__;
}
.vnfs-btn-danger:hover {
    background-color: rgba(235, 95, 85, 0.28);
    border-color: rgba(235, 95, 85, 0.72);
}
.vnfs-btn-txt {
    font-size: 12px;
    color: #f3ede0;
    padding: 0;
    margin: 0;
    white-space: nowrap;
    -unity-text-align: middle-center;
}

.vnfs-menu-item {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding: 8px 14px;
    min-height: 34px;
    margin: 2px 4px;
    border-radius: 4px;
    border-top-width: 1px;
    border-color: rgba(236, 230, 217, 0.12);
}
.vnfs-menu-item:hover {
    background-color: __ACCENT_18__;
}
.vnfs-menu-title {
    font-size: 14px;
    color: #ece6d9;
    padding: 0;
    margin: 0;
}
.vnfs-menu-val {
    font-size: 12px;
    color: __ACCENT__;
    margin-left: 12px;
    padding: 0;
}

.vnfs-prefs-bar {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding: 9px 14px;
    margin: 6px 12px;
    background-color: __ACCENT_14__;
    border-width: 1px;
    border-color: __ACCENT_40__;
    border-radius: 6px;
}
.vnfs-prefs-left {
    flex-direction: row;
    align-items: center;
}
.vnfs-prefs-k {
    font-size: 13px;
    color: #b4aca0;
    margin-right: 8px;
}
.vnfs-prefs-v {
    font-size: 14px;
    color: #f3ede0;
}
";

        private const string JonukasPanelUssTemplate = @"
#heft-farbprofile.vnfs-jonukas-styled {
    background-color: #211f1d;
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.28);
    border-radius: 10px;
    padding: 14px 16px 14px 16px;
    color: #ece6d9;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-sheet {
    display: none;
    opacity: 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-scroll {
    max-height: 700px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-nav {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    height: auto;
    min-height: 36px;
    padding: 0 0 10px 0;
    margin-bottom: 4px;
    border-bottom-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-nav-side {
    width: 84px;
    flex-direction: row;
    align-items: center;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-nav-end {
    justify-content: flex-end;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-nav-title {
    flex-grow: 1;
    flex-shrink: 1;
    font-size: 16px;
    color: #f3ede0;
    -unity-text-align: middle-center;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
#heft-farbprofile.vnfs-jonukas-styled .vnfs-hf-head {
    flex-direction: row;
    align-items: center;
    flex-shrink: 1;
}
#heft-farbprofile.vnfs-jonukas-styled .vnfs-hf-grip {
    font-size: 16px;
    color: #847d72;
    margin-right: 8px;
    padding: 0;
}
#heft-farbprofile.vnfs-jonukas-styled .vnfs-hf-title {
    font-size: 18px;
    color: #f3ede0;
    padding: 0;
    margin: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
#heft-farbprofile.vnfs-jonukas-styled .vnfs-hf-badge {
    font-size: 11px;
    color: __ACCENT__;
    background-color: rgba(255, 255, 255, 0.06);
    border-width: 1px;
    border-color: __ACCENT_40__;
    padding: 1px 7px;
    border-radius: 4px;
    margin-left: 8px;
    flex-shrink: 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-back {
    font-size: 12px;
    color: __ACCENT__;
    background-color: rgba(255, 255, 255, 0.06);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.16);
    border-radius: 5px;
    padding: 3px 8px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-back:hover {
    background-color: __ACCENT_22__;
    border-color: __ACCENT__;
    color: #ffffff;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-close {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    background-color: rgba(255, 255, 255, 0.08);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.16);
    font-size: 18px;
    color: #f3ede0;
    -unity-text-align: middle-center;
    padding: 0;
    margin: 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-close:hover {
    background-color: rgba(235, 95, 85, 0.34);
    border-color: rgba(235, 95, 85, 0.72);
    color: #ffffff;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-large {
    font-size: 19px;
    color: #f3ede0;
    margin: 4px 2px 2px 2px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-caption {
    font-size: 11.5px;
    color: #958d81;
    margin: 4px 2px 6px 2px;
    white-space: normal;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-section {
    font-size: 11px;
    letter-spacing: 1px;
    color: #9e9689;
    margin: 10px 0 4px 2px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-group {
    margin: 0 0 8px 0;
    background-color: rgba(255, 255, 255, 0.03);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
    border-radius: 8px;
    padding: 3px 10px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-group-gap {
    margin-top: 8px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row {
    min-height: 38px;
    padding: 3px 4px;
    border-top-width: 1px;
    border-color: rgba(236, 230, 217, 0.09);
    border-radius: 5px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-screen-row {
    min-height: 33px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-screen-row .hf-row-text {
    padding: 3px 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-first {
    border-top-width: 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-tap:hover {
    background-color: __ACCENT_14__;
    border-radius: 5px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-main {
    min-height: 36px;
    padding: 0 4px;
    border-radius: 5px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-text {
    padding: 4px 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-title {
    font-size: 13.5px;
    color: #e6dfd1;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-sub {
    font-size: 11.5px;
    color: #958d81;
    margin-top: 1px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-value {
    font-size: 13.5px;
    color: #b4aca0;
    margin-left: 10px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-row-label {
    font-size: 13px;
    color: #b4aca0;
    width: 64px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-tick-short,
#heft-farbprofile.vnfs-jonukas-styled .hf-tick-long {
    background-color: __ACCENT__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-radio-hit {
    width: 30px;
    height: 36px;
    justify-content: center;
    align-items: center;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-radio {
    width: 16px;
    height: 16px;
    border-radius: 8px;
    border-width: 2px;
    border-color: rgba(236, 230, 217, 0.45);
    justify-content: center;
    align-items: center;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-radio-hit:hover .hf-radio,
#heft-farbprofile.vnfs-jonukas-styled .hf-radio-on {
    border-color: __ACCENT__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-radio-dot {
    width: 8px;
    height: 8px;
    border-radius: 4px;
    background-color: __ACCENT__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-lead {
    width: 28px;
    font-size: 18px;
    -unity-text-align: middle-center;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-more {
    width: 32px;
    height: 36px;
    font-size: 18px;
    color: #847d72;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-more:hover {
    color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-chevron {
    font-size: 18px;
    color: #847d72;
    margin-left: 8px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-blue,
#heft-farbprofile.vnfs-jonukas-styled .hf-row-title.hf-blue,
#heft-farbprofile.vnfs-jonukas-styled .hf-lead.hf-blue {
    color: __ACCENT__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-red,
#heft-farbprofile.vnfs-jonukas-styled .hf-row-title.hf-red {
    color: #eb7a70;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-switch {
    width: 38px;
    height: 22px;
    border-radius: 11px;
    background-color: rgba(255, 255, 255, 0.08);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.22);
    padding: 1px;
    margin-left: 10px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-switch-on {
    background-color: __ACCENT_32__;
    border-color: __ACCENT__;
    justify-content: flex-end;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-knob {
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background-color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-field {
    flex-grow: 1;
    flex-shrink: 1;
    background-color: rgba(0, 0, 0, 0.28);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.18);
    border-radius: 5px;
    padding: 3px 8px;
    margin: 3px 0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-field:hover {
    border-color: __ACCENT_55__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-field .unity-base-text-field__input {
    background-color: rgba(0, 0, 0, 0);
    border-width: 0;
    padding: 0;
    --unity-selection-color: __ACCENT_32__;
    --unity-cursor-color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-field .unity-text-element {
    color: #f3ede0;
    font-size: 13.5px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-status {
    font-size: 12px;
    color: #9ed2b0;
    margin: 8px 0 0 0;
    padding-top: 8px;
    border-top-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
    -unity-text-align: middle-left;
    white-space: normal;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-status-error {
    color: #eb7a70;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-chip {
    border-radius: 4px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-sample {
    height: 54px;
    padding: 0 6px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-sample-name {
    font-size: 15px;
    color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-seg {
    flex-direction: row;
    margin: 8px 0 10px 0;
    background-color: rgba(0, 0, 0, 0.30);
    border-width: 0;
    border-radius: 7px;
    padding: 3px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-seg-item {
    flex-grow: 1;
    flex-basis: 0;
    height: 30px;
    border-left-width: 0;
    border-radius: 5px;
    font-size: 13px;
    letter-spacing: 0px;
    color: #c7bfb2;
    -unity-text-align: middle-center;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-seg-item:hover {
    background-color: rgba(255, 255, 255, 0.06);
    color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-seg-on {
    background-color: __ACCENT_22__;
    border-width: 1px;
    border-color: __ACCENT_65__;
    color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-seg-on:hover {
    background-color: __ACCENT_24__;
    border-color: __ACCENT__;
    color: #ffffff;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-presets {
    margin: 10px 0 2px 0;
    padding: 8px 10px;
    background-color: rgba(255, 255, 255, 0.03);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
    border-radius: 8px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-dot {
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.28);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-dot:hover {
    border-color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-dot-on {
    border-width: 2px;
    border-color: __ACCENT__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-dot-slash {
    background-color: #eb7a70;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexline {
    font-size: 12px;
    color: #9e9689;
    margin: 6px 2px 0 2px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexrow {
    margin: 10px 2px 2px 2px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexlabel {
    font-size: 11.5px;
    color: #9e9689;
    margin-right: 8px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexbox {
    width: 108px;
    height: 28px;
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.22);
    border-radius: 5px;
    background-color: rgba(0, 0, 0, 0.30);
    padding: 0 7px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexbox:hover {
    border-color: __ACCENT_55__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexbox-err,
#heft-farbprofile.vnfs-jonukas-styled .hf-hexbox-err:hover {
    border-color: #eb7a70;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexbox .unity-base-text-field__input {
    background-color: rgba(0, 0, 0, 0);
    border-width: 0;
    padding: 0;
    margin: 0;
    --unity-selection-color: __ACCENT_32__;
    --unity-cursor-color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexbox .unity-text-element {
    color: #f3ede0;
    font-size: 13px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexapply {
    width: 30px;
    height: 28px;
    margin-left: 6px;
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.22);
    border-radius: 5px;
    background-color: rgba(255, 255, 255, 0.08);
    font-size: 14px;
    color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hexapply:hover {
    background-color: __ACCENT_22__;
    border-color: __ACCENT__;
    color: #ffffff;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-stepper {
    flex-direction: row;
    align-items: center;
    margin-left: 10px;
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.20);
    border-radius: 6px;
    background-color: rgba(255, 255, 255, 0.06);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-step {
    width: 34px;
    height: 26px;
    font-size: 16px;
    color: #f3ede0;
    border-radius: 5px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-step:hover {
    background-color: __ACCENT_22__;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-step-line {
    width: 1px;
    height: 24px;
    background-color: rgba(236, 230, 217, 0.16);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-pos-dot,
#heft-farbprofile.vnfs-jonukas-styled .hf-mark-swatch {
    border-color: rgba(255, 255, 255, 0.28);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-mark-swatch {
    border-radius: 4px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-free {
    margin: 10px 0 0 0;
    padding: 10px;
    background-color: rgba(0, 0, 0, 0.26);
    border-width: 1px;
    border-color: rgba(236, 230, 217, 0.14);
    border-radius: 8px;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-sv {
    border-radius: 6px;
    border-color: rgba(236, 230, 217, 0.20);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-hue {
    border-radius: 6px;
    border-color: rgba(236, 230, 217, 0.20);
}
#heft-farbprofile.vnfs-jonukas-styled .hf-mark {
    border-color: #f3ede0;
}
#heft-farbprofile.vnfs-jonukas-styled .hf-mark-bar {
    border-color: #f3ede0;
    border-radius: 4px;
}
";

        internal static void Tick()
        {
            try
            {
                HandleHotkeys();

                long now = Environment.TickCount64;
                if (now >= _nextUiTickMs)
                {
                    _nextUiTickMs = now + 500;
                    if (!_jonukasPatched && _jonukasPatchAttempts < 6)
                        TryPatchJonukasColourPanel();

                    var mainRoot = FindMainRoot();
                    if (mainRoot != null)
                    {
                        SyncTopBarButtonVisibility(mainRoot);
                        SyncTopBarIconSizes(mainRoot);
                        SyncJonukasPanelStyle(mainRoot);
                        EnsureSettingsDropdownEntry(mainRoot);
                        EnsurePreferencesBar(mainRoot);

                        if (!_initialSyncDone)
                        {
                            _initialSyncDone = true;
                            FontEngineCore.ApplyCurrentConfigLive(forceAllSheets: true, saveConfig: false);
                        }
                        else
                        {
                            FontEngineCore.EnsureThemeSheetPinned();
                        }
                    }
                }

                if (_initialSyncDone && now >= _nextSheetSyncMs)
                {
                    _nextSheetSyncMs = now + 2000;
                    FontEngineCore.ApplyCurrentConfigLive(forceAllSheets: false, saveConfig: false);
                }
            }
            catch { }
        }

        private static void HandleHotkeys()
        {
            var kb = Keyboard.current;
            if (kb == null) return;

            bool hkDown = false;
            var hk = (FontEngineCore.Config.Hotkey ?? "F8").ToUpperInvariant();
            if (hk == "F6") hkDown = kb.f6Key != null && kb.f6Key.isPressed;
            else if (hk == "F7") hkDown = kb.f7Key != null && kb.f7Key.isPressed;
            else if (hk == "F8") hkDown = kb.f8Key != null && kb.f8Key.isPressed;
            else if (hk == "F11") hkDown = kb.f11Key != null && kb.f11Key.isPressed;
            else if (hk == "F12") hkDown = kb.f12Key != null && kb.f12Key.isPressed;

            if (hkDown && !_hotkeyWasDown)
                TogglePanel();
            _hotkeyWasDown = hkDown;

            bool esc = kb.escapeKey != null && kb.escapeKey.isPressed;
            if (esc && !_escWasDown && _window != null && _window.panel != null)
                ClosePanel();
            _escWasDown = esc;
        }

        private static Color ParseHex(string hex)
        {
            if (ColorUtility.TryParseHtmlString(hex, out var c)) return c;
            return new Color(0.49f, 0.80f, 0.96f, 1f);
        }

        private static string RgbaStr(string hex, float alpha)
        {
            var c = ParseHex(hex);
            int r = Mathf.RoundToInt(c.r * 255f);
            int g = Mathf.RoundToInt(c.g * 255f);
            int b = Mathf.RoundToInt(c.b * 255f);
            return $"rgba({r}, {g}, {b}, {alpha.ToString("0.00", CultureInfo.InvariantCulture)})";
        }

        private static StyleSheet GetUiSheet()
        {
            var acc = FontEngineCore.GetActiveAccent().SwatchHex;
            if (_uiSheet != null && _uiSheetAccent == acc) return _uiSheet;
            try
            {
                string uss = PanelUssTemplate
                    .Replace("__ACCENT__", acc)
                    .Replace("__ACCENT_14__", RgbaStr(acc, 0.14f))
                    .Replace("__ACCENT_16__", RgbaStr(acc, 0.16f))
                    .Replace("__ACCENT_18__", RgbaStr(acc, 0.18f))
                    .Replace("__ACCENT_22__", RgbaStr(acc, 0.22f))
                    .Replace("__ACCENT_24__", RgbaStr(acc, 0.24f))
                    .Replace("__ACCENT_40__", RgbaStr(acc, 0.40f))
                    .Replace("__ACCENT_55__", RgbaStr(acc, 0.55f))
                    .Replace("__ACCENT_65__", RgbaStr(acc, 0.65f));

                var loader = new FileSkinAssetLoader(null).Cast<ISkinAssetLoader>();
                var resolver = ConfinedSkinResolver.Create(Plugin.PluginDir, loader);
                var report = new USSDecoder.ReportBuilder();
                _uiSheet = USSDecoder.DecodeTextInternal(uss, resolver, report);
                if (_uiSheet != null)
                {
                    _uiSheet.name = "vnfs:ui.uss";
                    _uiSheet.hideFlags = HideFlags.DontUnloadUnusedAsset;
                    _uiSheetAccent = acc;
                }
                try
                {
                    var built = report.Build();
                    var sk = built?.Skipped?.TryCast<Il2CppSystem.Collections.Generic.IReadOnlyCollection<string>>();
                    if (sk != null && sk.Count > 0)
                        Plugin.Logger?.LogWarning($"vnfs:ui.uss skipped {sk.Count} rules (first: {built.Skipped[0]})");
                }
                catch { }
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogError($"GetUiSheet error: {ex}");
            }
            return _uiSheet;
        }

        private static StyleSheet GetJonukasUiSheet()
        {
            var acc = FontEngineCore.GetActiveAccent().SwatchHex;
            if (_jonukasSheet != null && _jonukasSheetAccent == acc) return _jonukasSheet;
            try
            {
                string uss = JonukasPanelUssTemplate
                    .Replace("__ACCENT__", acc)
                    .Replace("__ACCENT_14__", RgbaStr(acc, 0.14f))
                    .Replace("__ACCENT_22__", RgbaStr(acc, 0.22f))
                    .Replace("__ACCENT_24__", RgbaStr(acc, 0.24f))
                    .Replace("__ACCENT_32__", RgbaStr(acc, 0.32f))
                    .Replace("__ACCENT_40__", RgbaStr(acc, 0.40f))
                    .Replace("__ACCENT_55__", RgbaStr(acc, 0.55f))
                    .Replace("__ACCENT_65__", RgbaStr(acc, 0.65f));

                var loader = new FileSkinAssetLoader(null).Cast<ISkinAssetLoader>();
                var resolver = ConfinedSkinResolver.Create(Plugin.PluginDir, loader);
                var report = new USSDecoder.ReportBuilder();
                _jonukasSheet = USSDecoder.DecodeTextInternal(uss, resolver, report);
                if (_jonukasSheet != null)
                {
                    _jonukasSheet.name = "vnfs:jonukas.uss";
                    _jonukasSheet.hideFlags = HideFlags.DontUnloadUnusedAsset;
                    _jonukasSheetAccent = acc;
                }
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogWarning($"GetJonukasUiSheet error: {ex.Message}");
            }
            return _jonukasSheet;
        }

        internal static void TryPatchJonukasColourPanel()
        {
            if (_jonukasPatched) return;
            _jonukasPatchAttempts++;
            try
            {
                var cpType = AccessTools.TypeByName("HeftPlugin.ColourPanel");
                if (cpType == null) return;

                _jonukasPatched = true;
                _jonukasPanelField = AccessTools.Field(cpType, "_panel");
                _jonukasApplyLookMethod = AccessTools.Method(cpType, "ApplyLook");

                var harmony = Plugin.HarmonyInstance;
                if (harmony == null) return;

                var refreshMethod = AccessTools.Method(cpType, "Refresh");
                if (refreshMethod != null)
                {
                    harmony.Patch(
                        refreshMethod,
                        postfix: new HarmonyMethod(typeof(FontSwitcherUI), nameof(Jonukas_AfterRefresh)));
                }
                if (_jonukasApplyLookMethod != null)
                {
                    harmony.Patch(
                        _jonukasApplyLookMethod,
                        postfix: new HarmonyMethod(typeof(FontSwitcherUI), nameof(Jonukas_AfterApplyLook)));
                }
                Plugin.Logger?.LogInfo("Hooked JonukasSkinEnhanced ColourPanel (Refresh & ApplyLook) for unified UI styling.");
            }
            catch (Exception ex)
            {
                _jonukasPatched = true;
                Plugin.Logger?.LogWarning($"TryPatchJonukasColourPanel error: {ex.Message}");
            }
        }

        public static void Jonukas_AfterRefresh()
        {
            try
            {
                var panel = _jonukasPanelField?.GetValue(null) as VisualElement;
                if (panel != null && panel.panel != null)
                    StyleJonukasPanel(panel);
            }
            catch { }
        }

        public static void Jonukas_AfterApplyLook()
        {
            try
            {
                if (!FontEngineCore.Config.SyncJonukasMenuStyle) return;
                var panel = _jonukasPanelField?.GetValue(null) as VisualElement;
                if (panel != null && panel.panel != null)
                    StyleJonukasPanel(panel);
            }
            catch { }
        }

        internal static void SyncJonukasPanelStyle(VisualElement mainRoot, bool triggerRestoreLook = false)
        {
            try
            {
                VisualElement panel = null;
                if (_jonukasPanelField != null)
                {
                    try { panel = _jonukasPanelField.GetValue(null) as VisualElement; } catch { }
                }
                if ((panel == null || panel.panel == null) && mainRoot != null)
                {
                    var host = mainRoot.panel?.visualTree ?? mainRoot;
                    panel = FindByName(host, JonukasPanelName) ?? FindByName(mainRoot, JonukasPanelName);
                }
                if (panel == null || panel.panel == null) return;

                StyleJonukasPanel(panel, triggerRestoreLook);
            }
            catch { }
        }

        private static void StyleJonukasPanel(VisualElement panel, bool triggerRestoreLook = false)
        {
            if (panel == null) return;
            try
            {
                if (!FontEngineCore.Config.SyncJonukasMenuStyle)
                {
                    bool hadStyle = panel.ClassListContains("vnfs-jonukas-styled");
                    for (int i = panel.styleSheets.count - 1; i >= 0; i--)
                    {
                        var s = panel.styleSheets[i];
                        if (s != null && s.name == "vnfs:jonukas.uss")
                        {
                            panel.styleSheets.Remove(s);
                            hadStyle = true;
                        }
                    }
                    if (!hadStyle) return;

                    panel.RemoveFromClassList("vnfs-jonukas-styled");

                    var sheetEl = FindByClass(panel, "hf-sheet");
                    if (sheetEl != null) sheetEl.style.display = new StyleEnum<DisplayStyle>(StyleKeyword.Null);

                    var head = FindByName(panel, JonukasHeadName);
                    if (head != null)
                    {
                        var side = head.parent;
                        head.RemoveFromHierarchy();
                        if (side != null)
                        {
                            side.style.width = new StyleLength(StyleKeyword.Null);
                            side.style.flexGrow = new StyleFloat(StyleKeyword.Null);
                            side.style.flexShrink = new StyleFloat(StyleKeyword.Null);
                        }
                    }

                    var navEnd = FindByClass(panel, "hf-nav-end");
                    if (navEnd != null)
                    {
                        navEnd.style.width = new StyleLength(StyleKeyword.Null);
                        navEnd.style.flexShrink = new StyleFloat(StyleKeyword.Null);
                    }

                    RestoreHiddenElements(panel);

                    if (triggerRestoreLook && _jonukasApplyLookMethod != null)
                    {
                        try { _jonukasApplyLookMethod.Invoke(null, null); } catch { }
                    }
                    try { panel.MarkDirtyRepaint(); } catch { }
                    return;
                }

                var jSheet = GetJonukasUiSheet();
                bool sheetUpdated = false;
                if (jSheet != null)
                {
                    var lastSheet = panel.styleSheets.count > 0 ? panel.styleSheets[panel.styleSheets.count - 1] : null;
                    bool alreadyLast = lastSheet != null && lastSheet.Pointer == jSheet.Pointer;
                    if (!alreadyLast)
                    {
                        for (int i = panel.styleSheets.count - 1; i >= 0; i--)
                        {
                            var s = panel.styleSheets[i];
                            if (s != null && s.name == "vnfs:jonukas.uss")
                                panel.styleSheets.Remove(s);
                        }
                        panel.styleSheets.Add(jSheet);
                        sheetUpdated = true;
                    }
                }

                if (!panel.ClassListContains("vnfs-jonukas-styled"))
                {
                    panel.AddToClassList("vnfs-jonukas-styled");
                    sheetUpdated = true;
                }

                // Neutralize Jonukas ApplyLook() light-skin class & inline color so dark FM27 UI & Font theme stays crisp
                if (panel.ClassListContains("hf-light"))
                    panel.RemoveFromClassList("hf-light");
                panel.style.color = new StyleColor(new Color(0.925f, 0.902f, 0.851f, 1f));

                var paperSheet = FindByClass(panel, "hf-sheet");
                if (paperSheet != null)
                    paperSheet.style.display = new StyleEnum<DisplayStyle>(DisplayStyle.None);

                ApplyJonukasHeaderPolish(panel);
                if (sheetUpdated)
                {
                    try { panel.MarkDirtyRepaint(); } catch { }
                }
            }
            catch { }
        }

        private static void RestoreHiddenElements(VisualElement el)
        {
            if (el == null) return;
            if (el.ClassListContains("vnfs-hf-hidden"))
            {
                el.RemoveFromClassList("vnfs-hf-hidden");
                el.style.display = new StyleEnum<DisplayStyle>(StyleKeyword.Null);
            }
            int n = el.childCount;
            for (int i = 0; i < n; i++)
                RestoreHiddenElements(el[i]);
        }

        private static void ApplyJonukasHeaderPolish(VisualElement panel)
        {
            var nav = FindByClass(panel, "hf-nav");
            if (nav == null) return;

            // Only apply Page-0 header promotion when there is no Back button and an .hf-large title exists
            if (FindByClass(nav, "hf-back") != null) return;

            var largeEl = FindByClass(panel, "hf-large")?.TryCast<Label>();
            if (largeEl == null) return;

            var navLeft = nav.childCount > 0 ? nav[0] : null;
            var navTitle = FindByClass(nav, "hf-nav-title");
            var navEnd = FindByClass(nav, "hf-nav-end");
            if (navLeft == null) return;

            var existingHead = FindByName(navLeft, JonukasHeadName);
            if (existingHead == null)
            {
                string rawTitle = (largeEl.text ?? "Jonukas Enhanced").Trim();
                if (string.IsNullOrEmpty(rawTitle)) rawTitle = "Jonukas Enhanced";

                var head = new VisualElement();
                head.name = JonukasHeadName;
                head.AddToClassList("vnfs-hf-head");
                head.pickingMode = PickingMode.Ignore;

                var grip = MakeGripElement();

                var title = MakeLabel(rawTitle.ToUpperInvariant(), 700, "vnfs-hf-title");
                title.pickingMode = PickingMode.Ignore;

                var badge = MakeLabel("F10", 600, "vnfs-hf-badge");
                badge.pickingMode = PickingMode.Ignore;

                head.Add(grip);
                head.Add(title);
                head.Add(badge);
                navLeft.Add(head);
            }
            else
            {
                for (int i = 0; i < existingHead.childCount; i++)
                {
                    var child = existingHead[i];
                    ApplyChromeFont(child, child.ClassListContains("vnfs-hf-badge") ? 600 : 700);
                }
            }

            navLeft.style.width = new StyleLength(StyleKeyword.Auto);
            navLeft.style.flexGrow = new StyleFloat(1f);
            navLeft.style.flexShrink = new StyleFloat(1f);

            if (navEnd != null)
            {
                navEnd.style.width = new StyleLength(StyleKeyword.Auto);
                navEnd.style.flexShrink = new StyleFloat(0f);
            }

            if (navTitle != null)
            {
                navTitle.AddToClassList("vnfs-hf-hidden");
                navTitle.style.display = new StyleEnum<DisplayStyle>(DisplayStyle.None);
            }

            largeEl.AddToClassList("vnfs-hf-hidden");
            largeEl.style.display = new StyleEnum<DisplayStyle>(DisplayStyle.None);
        }

        private static Texture2D GetFontIconTexture()
        {
            if (_iconTexture != null) return _iconTexture;
            const int S = 48;
            var tex = new Texture2D(S, S, TextureFormat.RGBA32, false);
            tex.hideFlags = HideFlags.DontUnloadUnusedAsset;
            tex.filterMode = FilterMode.Bilinear;
            tex.wrapMode = TextureWrapMode.Clamp;

            var pixels = new Color[S * S];
            for (int py = 0; py < S; py++)
            {
                float y = (S - 1 - py) + 0.5f;
                for (int px = 0; px < S; px++)
                {
                    float x = px + 0.5f;
                    float d = 999f;
                    d = Mathf.Min(d, DistSeg(x, y, 16.0f, 10.5f, 7.5f, 37.0f) - 1.75f);
                    d = Mathf.Min(d, DistSeg(x, y, 16.0f, 10.5f, 24.5f, 37.0f) - 1.75f);
                    d = Mathf.Min(d, DistSeg(x, y, 10.8f, 28.5f, 21.2f, 28.5f) - 1.55f);
                    d = Mathf.Min(d, DistArc(x, y, 34.8f, 23.2f, 5.0f, 200f, 360f) - 1.55f);
                    d = Mathf.Min(d, DistSeg(x, y, 39.8f, 23.2f, 39.8f, 37.0f) - 1.60f);
                    d = Mathf.Min(d, DistEllipse(x, y, 34.5f, 32.0f, 5.2f, 4.7f) - 1.50f);

                    float alpha = Mathf.Clamp01(0.55f - d * 0.85f);
                    pixels[py * S + px] = new Color(1f, 1f, 1f, alpha);
                }
            }
            tex.SetPixels(pixels);
            tex.Apply(false, true);
            _iconTexture = tex;
            return _iconTexture;
        }

        private static float DistSeg(float px, float py, float ax, float ay, float bx, float by)
        {
            float vx = bx - ax, vy = by - ay;
            float wx = px - ax, wy = py - ay;
            float c1 = vx * wx + vy * wy;
            if (c1 <= 0f) return Mathf.Sqrt(wx * wx + wy * wy);
            float c2 = vx * vx + vy * vy;
            if (c2 <= c1) { float dx = px - bx, dy = py - by; return Mathf.Sqrt(dx * dx + dy * dy); }
            float t = c1 / c2;
            float dx2 = px - (ax + t * vx), dy2 = py - (ay + t * vy);
            return Mathf.Sqrt(dx2 * dx2 + dy2 * dy2);
        }

        private static float DistArc(float px, float py, float cx, float cy, float r, float degStart, float degEnd)
        {
            float dx = px - cx, dy = py - cy;
            float ang = Mathf.Atan2(dy, dx) * Mathf.Rad2Deg;
            if (ang < 0f) ang += 360f;
            if (ang >= degStart && ang <= degEnd)
                return Mathf.Abs(Mathf.Sqrt(dx * dx + dy * dy) - r);
            float a1 = degStart * Mathf.Deg2Rad, a2 = degEnd * Mathf.Deg2Rad;
            float d1 = Mathf.Sqrt((px - (cx + r * Mathf.Cos(a1))) * (px - (cx + r * Mathf.Cos(a1))) +
                                  (py - (cy + r * Mathf.Sin(a1))) * (py - (cy + r * Mathf.Sin(a1))));
            float d2 = Mathf.Sqrt((px - (cx + r * Mathf.Cos(a2))) * (px - (cx + r * Mathf.Cos(a2))) +
                                  (py - (cy + r * Mathf.Sin(a2))) * (py - (cy + r * Mathf.Sin(a2))));
            return Mathf.Min(d1, d2);
        }

        private static float DistEllipse(float px, float py, float cx, float cy, float rx, float ry)
        {
            float nx = (px - cx) / rx;
            float ny = (py - cy) / ry;
            float len = Mathf.Sqrt(nx * nx + ny * ny);
            if (len < 0.0001f) return Mathf.Min(rx, ry);
            return Mathf.Abs(len - 1f) * ((rx + ry) * 0.5f);
        }

        private static void ApplyChromeFont(VisualElement el, int weight)
        {
            if (el == null) return;
            var fa = FontEngineCore.GetUiChromeFont(weight);
            if (fa != null)
                el.style.unityFontDefinition = new StyleFontDefinition(fa);
        }

        private static Label MakeLabel(string text, int weight, params string[] classes)
        {
            var lbl = new Label(text ?? "");
            lbl.AddToClassList("vnfs-keep-font");
            foreach (var c in classes)
                if (!string.IsNullOrEmpty(c)) lbl.AddToClassList(c);
            ApplyChromeFont(lbl, weight);
            return lbl;
        }

        private static void BindClick(VisualElement el, Action managedAction, bool persistent)
        {
            if (el == null || managedAction == null) return;
            el.pickingMode = PickingMode.Position;

            Action wrapper = () =>
            {
                try { managedAction(); }
                catch (Exception ex) { Plugin.Logger?.LogError($"Click handler error: {ex}"); }
            };

            var ilAction = DelegateSupport.ConvertDelegate<Il2CppSystem.Action>(wrapper);
            var clickable = new Clickable(ilAction);
            UnityEngine.UIElements.VisualElementExtensions.AddManipulator(el, clickable.Cast<IManipulator>());

            var bucket = persistent ? _persistentHandlers : _windowHandlers;
            bucket.Add(wrapper);
            bucket.Add(ilAction);
            bucket.Add(clickable);
        }

        private static void BindPointer<T>(VisualElement el, Action<T> handler, bool persistent) where T : EventBase<T>, new()
        {
            Action<T> wrapper = evt =>
            {
                try { handler(evt); }
                catch (Exception ex) { Plugin.Logger?.LogError($"Pointer handler error: {ex}"); }
            };
            var cb = DelegateSupport.ConvertDelegate<EventCallback<T>>(wrapper);
            el.RegisterCallback(cb, TrickleDown.NoTrickleDown);

            var bucket = persistent ? _persistentHandlers : _windowHandlers;
            bucket.Add(wrapper);
            bucket.Add(cb);
        }

        private static void MakeDraggable(VisualElement handle, VisualElement targetWindow, VisualElement host)
        {
            bool dragging = false;
            Vector2 startPointer = Vector2.zero;
            Vector2 startPos = Vector2.zero;

            BindPointer<PointerDownEvent>(handle, evt =>
            {
                if (evt.button != 0) return;
                var t = evt.target?.TryCast<VisualElement>();
                while (t != null && t.Pointer != handle.Pointer)
                {
                    if (t.ClassListContains("vnfs-close")) return;
                    t = t.parent;
                }

                if (evt.clickCount >= 2)
                {
                    FontEngineCore.Config.PanelX = -1f;
                    FontEngineCore.Config.PanelY = -1f;
                    FontEngineCore.Config.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                    PlaceWindow(targetWindow, host);
                    return;
                }

                dragging = true;
                startPointer = new Vector2(evt.position.x, evt.position.y);
                startPos = new Vector2(targetWindow.resolvedStyle.left, targetWindow.resolvedStyle.top);
                if (float.IsNaN(startPos.x)) startPos.x = 60f;
                if (float.IsNaN(startPos.y)) startPos.y = 68f;
                PointerCaptureHelper.CapturePointer(handle.Cast<IEventHandler>(), evt.pointerId);
            }, persistent: false);

            BindPointer<PointerMoveEvent>(handle, evt =>
            {
                if (!dragging) return;
                if ((evt.pressedButtons & 1) == 0) { dragging = false; return; }
                var delta = new Vector2(evt.position.x, evt.position.y) - startPointer;
                var pos = ClampPos(startPos + delta, targetWindow, host);
                targetWindow.style.left = new StyleLength(pos.x);
                targetWindow.style.top = new StyleLength(pos.y);
            }, persistent: false);

            BindPointer<PointerUpEvent>(handle, evt =>
            {
                if (!dragging) return;
                dragging = false;
                try { PointerCaptureHelper.ReleasePointer(handle.Cast<IEventHandler>(), evt.pointerId); } catch { }
                float lx = targetWindow.resolvedStyle.left;
                float ly = targetWindow.resolvedStyle.top;
                if (!float.IsNaN(lx) && !float.IsNaN(ly))
                {
                    FontEngineCore.Config.PanelX = lx;
                    FontEngineCore.Config.PanelY = ly;
                    FontEngineCore.Config.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                }
            }, persistent: false);
        }

        private static Vector2 ClampPos(Vector2 p, VisualElement win, VisualElement host)
        {
            float vw = host != null ? host.worldBound.width : 1920f;
            float vh = host != null ? host.worldBound.height : 1080f;
            if (float.IsNaN(vw) || vw < 400f) vw = 1920f;
            if (float.IsNaN(vh) || vh < 300f) vh = 1080f;
            float maxX = Math.Max(16f, vw - 610f - 16f);
            float maxY = Math.Max(16f, vh - 120f);
            return new Vector2(Mathf.Clamp(p.x, 12f, maxX), Mathf.Clamp(p.y, 12f, maxY));
        }

        private static void PlaceWindow(VisualElement win, VisualElement host)
        {
            float vw = host != null ? host.worldBound.width : 1920f;
            float vh = host != null ? host.worldBound.height : 1080f;
            if (float.IsNaN(vw) || vw < 600f) vw = 1920f;
            if (float.IsNaN(vh) || vh < 400f) vh = 1080f;
            win.style.maxHeight = new StyleLength(Mathf.Clamp(vh - 90f, 440f, 840f));
            if (_activeScroll != null)
            {
                float chromeExtra = (_activeTab == 0 && FontEngineCore.Config.SplitFonts) ? 380f : 260f;
                _activeScroll.style.maxHeight = new StyleLength(Mathf.Clamp(vh - chromeExtra, 240f, 560f));
            }

            Vector2 desired = FontEngineCore.Config.PanelX >= 0f && FontEngineCore.Config.PanelY >= 0f
                ? new Vector2(FontEngineCore.Config.PanelX, FontEngineCore.Config.PanelY)
                : new Vector2(Math.Max(24f, vw - 610f - 28f), 64f);

            var pos = ClampPos(desired, win, host);
            win.style.left = new StyleLength(pos.x);
            win.style.top = new StyleLength(pos.y);
        }

        private static VisualElement FindMainRoot()
        {
            try
            {
                var docs = Resources.FindObjectsOfTypeAll(Il2CppType.Of<UIDocument>());
                VisualElement fallback = null;
                foreach (var obj in docs)
                {
                    var doc = obj?.TryCast<UIDocument>();
                    if (doc == null) continue;
                    var root = doc.rootVisualElement;
                    if (root == null || root.panel == null) continue;
                    if (doc.gameObject != null && doc.gameObject.name == "MainUIDocument")
                        return root;
                    if (fallback == null) fallback = root;
                }
                return fallback;
            }
            catch { return null; }
        }

        private static VisualElement FindByName(VisualElement root, string name)
        {
            if (root == null) return null;
            if (root.name == name) return root;
            int n = root.childCount;
            for (int i = 0; i < n; i++)
            {
                var found = FindByName(root[i], name);
                if (found != null) return found;
            }
            return null;
        }

        private static VisualElement FindByClass(VisualElement root, string className)
        {
            if (root == null) return null;
            if (root.ClassListContains(className)) return root;
            int n = root.childCount;
            for (int i = 0; i < n; i++)
            {
                var found = FindByClass(root[i], className);
                if (found != null) return found;
            }
            return null;
        }

        internal static void SyncTopBarButtonVisibility(VisualElement mainRoot)
        {
            if (!FontEngineCore.Config.ShowTopBarButton)
            {
                if (_topButton != null)
                {
                    try { _topButton.RemoveFromHierarchy(); } catch { }
                    _topButton = null;
                }
                var stray = FindByName(mainRoot, TopButtonName);
                if (stray != null)
                {
                    try { stray.RemoveFromHierarchy(); } catch { }
                }
                return;
            }

            if (_topButton != null && _topButton.panel != null) return;

            var menu = FindByName(mainRoot, "NonDiageticMenu");
            if (menu == null) return;

            var existing = FindByName(menu, TopButtonName);
            if (existing != null) { _topButton = existing; return; }

            var wb = menu.worldBound;
            if (float.IsNaN(wb.x) || wb.x < -1000f || wb.width <= 0f) return;

            long now = Environment.TickCount64;
            if (menu.Pointer != _menuSeenPtr)
            {
                _menuSeenPtr = menu.Pointer;
                _menuSeenAtMs = now;
                return;
            }
            if (now - _menuSeenAtMs < 1800) return;

            var sheet = GetUiSheet();
            var btn = new VisualElement();
            btn.name = TopButtonName;
            if (sheet != null) btn.styleSheets.Add(sheet);
            btn.AddToClassList("vnfs-topbtn");

            var iconBox = new VisualElement();
            iconBox.AddToClassList("vnfs-topbtn-icon");
            iconBox.pickingMode = PickingMode.Ignore;

            var iconLayer = new VisualElement();
            iconLayer.AddToClassList("vnfs-topbtn-layer");
            iconLayer.AddToClassList("nd-flat-black");
            iconLayer.style.backgroundImage = new StyleBackground(GetFontIconTexture());
            iconLayer.pickingMode = PickingMode.Ignore;

            iconBox.Add(iconLayer);
            btn.Add(iconBox);

            BindClick(btn, () =>
            {
                Plugin.Logger?.LogInfo("Top-bar Aa button clicked.");
                TogglePanel();
            }, persistent: true);

            var gear = FindByName(menu, "ShowFMMenuDropdownSwitch");
            VisualElement directAnchor = gear;
            while (directAnchor != null && directAnchor.parent != null && directAnchor.parent.Pointer != menu.Pointer)
                directAnchor = directAnchor.parent;
            int idx = directAnchor != null ? menu.IndexOf(directAnchor) : menu.childCount;
            if (idx < 0) idx = menu.childCount;
            menu.Insert(idx, btn);

            _topButton = btn;
            ApplyIconSizeToButton(btn, FontEngineCore.Config.TopBarIconSize, "vnfs-topbtn-icon", "vnfs-topbtn-layer");
            Plugin.Logger?.LogInfo($"Injected top-bar 'Aa' icon button into NonDiageticMenu at index {idx}.");
        }

        internal static void SyncTopBarIconSizes(VisualElement mainRoot)
        {
            if (mainRoot == null) return;
            try
            {
                int sz = FontEngineCore.Config.TopBarIconSize;
                // Resize Jonukas Skin Enhanced pipette icon (#heft-farbtafel-knopf) cleanly via inline styles
                var jonukasBtn = FindByName(mainRoot, "heft-farbtafel-knopf");
                if (jonukasBtn != null)
                    ApplyIconSizeToButton(jonukasBtn, sz, "hf-topbtn-icon", "hf-topbtn-layer");

                // Keep our own Aa icon matched to the exact same size
                var aaBtn = (_topButton != null && _topButton.panel != null) ? _topButton : FindByName(mainRoot, TopButtonName);
                if (aaBtn != null)
                    ApplyIconSizeToButton(aaBtn, sz, "vnfs-topbtn-icon", "vnfs-topbtn-layer");
            }
            catch { }
        }

        private static void ApplyIconSizeToButton(VisualElement btn, int iconPx, string iconClass, string layerClass)
        {
            if (btn == null) return;
            float btnW = Math.Max(26f, iconPx + 12f);
            btn.style.width = new StyleLength(btnW);
            btn.style.minWidth = new StyleLength(btnW);

            void Walk(VisualElement el)
            {
                if (el == null) return;
                if (el.ClassListContains(iconClass) || el.ClassListContains(layerClass))
                {
                    el.style.width = new StyleLength(iconPx);
                    el.style.height = new StyleLength(iconPx);
                }
                int n = el.childCount;
                for (int i = 0; i < n; i++) Walk(el[i]);
            }
            Walk(btn);
        }

        private static void EnsureSettingsDropdownEntry(VisualElement mainRoot)
        {
            try
            {
                if (FindByName(mainRoot, MenuItemName) != null)
                {
                    if (_menuCurrentLabel != null)
                    {
                        _menuCurrentLabel.text = FontEngineCore.ActiveSummaryShort();
                        ApplyChromeFont(_menuCurrentLabel, 600);
                    }
                    return;
                }

                var prefLabel = FindSettingsMenuPreferencesItem(mainRoot);
                if (prefLabel == null) return;

                var row = prefLabel;
                VisualElement listContainer = null;
                for (int depth = 0; depth < 6 && row != null && row.parent != null; depth++)
                {
                    if (row.parent.childCount >= 5) { listContainer = row.parent; break; }
                    row = row.parent;
                }
                if (listContainer == null || row == null) return;

                if (!ContainsAnyText(listContainer, "Lưu trò chơi", "Save Game", "Tải trò chơi", "Load Game", "Ghi công", "Credits"))
                    return;

                var sheet = GetUiSheet();
                var item = new VisualElement();
                item.name = MenuItemName;
                if (sheet != null) item.styleSheets.Add(sheet);
                item.AddToClassList("vnfs-menu-item");

                var title = MakeLabel("Giao diện & Phông chữ", 500, "vnfs-menu-title");
                title.pickingMode = PickingMode.Ignore;

                _menuCurrentLabel = MakeLabel(FontEngineCore.ActiveSummaryShort(), 600, "vnfs-menu-val");
                _menuCurrentLabel.pickingMode = PickingMode.Ignore;

                item.Add(title);
                item.Add(_menuCurrentLabel);

                BindClick(item, () =>
                {
                    Plugin.Logger?.LogInfo("Settings dropdown 'Giao diện & Phông chữ' clicked.");
                    OpenPanel();
                }, persistent: true);

                int insertIdx = listContainer.childCount;
                for (int i = 0; i < listContainer.childCount; i++)
                {
                    if (listContainer[i].Pointer == row.Pointer) { insertIdx = i + 1; break; }
                }
                listContainer.Insert(insertIdx, item);
            }
            catch { }
        }

        private static VisualElement FindSettingsMenuPreferencesItem(VisualElement el)
        {
            if (el == null || el.name == WindowName) return null;
            var te = el.TryCast<UnityEngine.UIElements.TextElement>();
            if (te != null)
            {
                var t = (te.text ?? "").Trim();
                if (string.Equals(t, "Tùy chọn", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(t, "Preferences", StringComparison.OrdinalIgnoreCase))
                {
                    var wb = el.worldBound;
                    if (!float.IsNaN(wb.width) && wb.width > 20f && wb.height > 8f)
                        return el;
                }
            }
            int n = el.childCount;
            for (int i = 0; i < n; i++)
            {
                var found = FindSettingsMenuPreferencesItem(el[i]);
                if (found != null) return found;
            }
            return null;
        }

        private static bool ContainsAnyText(VisualElement el, params string[] needles)
        {
            if (el == null) return false;
            var te = el.TryCast<UnityEngine.UIElements.TextElement>();
            if (te != null)
            {
                var t = (te.text ?? "").Trim();
                foreach (var needle in needles)
                    if (string.Equals(t, needle, StringComparison.OrdinalIgnoreCase))
                        return true;
            }
            int n = el.childCount;
            for (int i = 0; i < n; i++)
                if (ContainsAnyText(el[i], needles)) return true;
            return false;
        }

        private static void EnsurePreferencesBar(VisualElement mainRoot)
        {
            try
            {
                var existing = FindByName(mainRoot, PrefsBarName);
                if (existing != null)
                {
                    if (_prefsCurrentLabel != null)
                    {
                        _prefsCurrentLabel.text = FontEngineCore.ActiveSummaryShort();
                        ApplyChromeFont(_prefsCurrentLabel, 700);
                    }
                    return;
                }

                var prefsContainer = FindByClass(mainRoot, "preferences-card-tab-padding");
                if (prefsContainer == null) return;
                var wb = prefsContainer.worldBound;
                if (float.IsNaN(wb.width) || wb.width <= 0f) return;

                var sheet = GetUiSheet();
                var bar = new VisualElement();
                bar.name = PrefsBarName;
                if (sheet != null) bar.styleSheets.Add(sheet);
                bar.AddToClassList("vnfs-prefs-bar");

                var left = new VisualElement();
                left.AddToClassList("vnfs-prefs-left");

                var k = MakeLabel("Giao diện & Phông chữ:", 400, "vnfs-prefs-k");
                _prefsCurrentLabel = MakeLabel(FontEngineCore.ActiveSummaryShort(), 700, "vnfs-prefs-v");

                left.Add(k);
                left.Add(_prefsCurrentLabel);

                var btn = new VisualElement();
                btn.AddToClassList("vnfs-btn");
                var bt = MakeLabel("Tùy biến ngay ▸", 600, "vnfs-btn-txt");
                bt.pickingMode = PickingMode.Ignore;
                btn.Add(bt);
                BindClick(btn, () =>
                {
                    Plugin.Logger?.LogInfo("Preferences 'Tùy biến ngay' clicked.");
                    OpenPanel();
                }, persistent: true);

                bar.Add(left);
                bar.Add(btn);
                prefsContainer.Insert(0, bar);
            }
            catch { }
        }

        internal static void TogglePanel()
        {
            long now = Environment.TickCount64;
            if (now - _lastToggleMs < 180) return;
            _lastToggleMs = now;

            if (_window != null && _window.panel != null) ClosePanel();
            else OpenPanel();
        }

        internal static void ClosePanel()
        {
            try
            {
                if (_activeScroll != null && _activeTab >= 0 && _activeTab < _savedScrollByTab.Length)
                {
                    try { _savedScrollByTab[_activeTab] = _activeScroll.scrollOffset; } catch { }
                    _activeScroll = null;
                }
                if (_window != null)
                {
                    _window.RemoveFromHierarchy();
                    _window = null;
                    _statusLabel = null;
                }
                _windowHandlers.Clear();
            }
            catch { }
        }

        private static void ApplyAndRefresh(string statusMsg)
        {
            FontEngineCore.ApplyCurrentConfigLive(forceAllSheets: true, saveConfig: true);
            if (_prefsCurrentLabel != null)
            {
                _prefsCurrentLabel.text = FontEngineCore.ActiveSummaryShort();
                ApplyChromeFont(_prefsCurrentLabel, 700);
            }
            if (_menuCurrentLabel != null)
            {
                _menuCurrentLabel.text = FontEngineCore.ActiveSummaryShort();
                ApplyChromeFont(_menuCurrentLabel, 600);
            }
            OpenPanel(statusMsg);
        }

        internal static void OpenPanel(string customStatus = null)
        {
            try
            {
                ClosePanel();
                var mainRoot = FindMainRoot();
                if (mainRoot == null) return;

                var host = mainRoot.panel?.visualTree ?? mainRoot;
                var sheet = GetUiSheet();

                var win = new VisualElement();
                win.name = WindowName;
                if (sheet != null) win.styleSheets.Add(sheet);
                win.AddToClassList("vnfs-window");
                win.AddToClassList("vnfs-keep-font");
                ApplyChromeFont(win, 400);

                // Draggable Header
                var header = new VisualElement();
                header.AddToClassList("vnfs-header");

                var hLeft = new VisualElement();
                hLeft.AddToClassList("vnfs-header-left");
                hLeft.pickingMode = PickingMode.Ignore;

                var grip = MakeGripElement();
                var title = MakeLabel("FM27 UI & FONT", 700, "vnfs-title");
                title.pickingMode = PickingMode.Ignore;
                var ver = MakeLabel($"v{Plugin.PluginVersion}", 600, "vnfs-ver");
                ver.pickingMode = PickingMode.Ignore;

                hLeft.Add(grip);
                hLeft.Add(title);
                hLeft.Add(ver);

                var closeBtn = new VisualElement();
                closeBtn.AddToClassList("vnfs-close");
                var closeTxt = MakeLabel("×", 700, "vnfs-close-txt");
                closeTxt.pickingMode = PickingMode.Ignore;
                closeBtn.Add(closeTxt);
                BindClick(closeBtn, () => ClosePanel(), persistent: false);

                header.Add(hLeft);
                header.Add(closeBtn);
                MakeDraggable(header, win, host);
                win.Add(header);

                // 3-Tab Navigation Bar
                var tabs = new VisualElement();
                tabs.AddToClassList("vnfs-tabs");

                tabs.Add(MakeTabButton($"Phông chữ ({FontEngineCore.Presets.Count})", _activeTab == 0, () => { _activeTab = 0; OpenPanel(); }));
                tabs.Add(MakeTabButton("Giao diện", _activeTab == 1, () => { _activeTab = 1; OpenPanel(); }));
                tabs.Add(MakeTabButton("Tinh chỉnh", _activeTab == 2, () => { _activeTab = 2; OpenPanel(); }));
                win.Add(tabs);

                // Active Tab Body
                if (_activeTab == 0) BuildFontsTab(win);
                else if (_activeTab == 1) BuildAppearanceTab(win);
                else BuildTweaksTab(win);

                // Footer
                var footer = new VisualElement();
                footer.AddToClassList("vnfs-footer");

                string statusMsg = !string.IsNullOrEmpty(customStatus)
                    ? customStatus
                    : $"{FontEngineCore.ActiveSummaryShort()} • {Mathf.RoundToInt(FontEngineCore.Config.FontScale * 100)}% • {FontEngineCore.GetActiveAccent().Name}";
                _statusLabel = MakeLabel(statusMsg, 500, "vnfs-status");

                var fBtns = new VisualElement();
                fBtns.AddToClassList("vnfs-footer-btns");

                if (_activeTab == 0)
                {
                    fBtns.Add(MakeActionButton("Mở thư mục", false, () => OpenExplorerFolder(Plugin.FontsDir, "Đã mở thư mục fonts — thả file .ttf rồi bấm Quét lại.")));
                    fBtns.Add(MakeActionButton("Quét lại", false, () =>
                    {
                        FontEngineCore.ScanPresets();
                        FontEngineCore.ResolveActivePresets();
                        OpenPanel($"Đã quét lại: tìm thấy {FontEngineCore.Presets.Count} bộ font");
                    }));
                }
                else if (_activeTab == 1)
                {
                    fBtns.Add(MakeActionButton("Mở thư mục nền", false, () => OpenExplorerFolder(Plugin.BackgroundsDir, "Đã mở thư mục backgrounds — thả ảnh .jpg/.png rồi bấm Quét lại.")));
                    fBtns.Add(MakeActionButton("Quét lại", false, () =>
                    {
                        FontEngineCore.ScanBackgrounds();
                        OpenPanel($"Đã quét lại: tìm thấy {FontEngineCore.BackgroundFiles.Count} ảnh nền");
                    }));
                }
                else
                {
                    fBtns.Add(MakeActionButton("Đặt lại mặc định", true, () =>
                    {
                        FontEngineCore.Config.ResetDefaults();
                        var main = FindMainRoot();
                        if (main != null)
                        {
                            SyncTopBarButtonVisibility(main);
                            SyncTopBarIconSizes(main);
                            SyncJonukasPanelStyle(main, triggerRestoreLook: true);
                        }
                        ApplyAndRefresh("Đã khôi phục toàn bộ cài đặt mặc định.");
                    }));
                }

                footer.Add(_statusLabel);
                footer.Add(fBtns);
                win.Add(footer);

                host.Add(win);
                PlaceWindow(win, host);
                win.BringToFront();
                _window = win;
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogError($"OpenPanel error: {ex}");
            }
        }

        private static void OpenExplorerFolder(string dir, string msg)
        {
            try
            {
                Directory.CreateDirectory(dir);
                Process.Start(new ProcessStartInfo { FileName = dir, UseShellExecute = true });
                if (_statusLabel != null) _statusLabel.text = msg;
            }
            catch (Exception ex)
            {
                Plugin.Logger?.LogError($"OpenExplorerFolder error: {ex}");
            }
        }

        private static VisualElement MakeTabButton(string label, bool active, Action onClick)
        {
            var t = new VisualElement();
            t.AddToClassList("vnfs-tab");
            if (active) t.AddToClassList("vnfs-tab-on");
            var l = MakeLabel(label, active ? 700 : 500, "vnfs-tab-txt");
            l.pickingMode = PickingMode.Ignore;
            t.Add(l);
            BindClick(t, onClick, persistent: false);
            return t;
        }

        private static VisualElement MakeGripElement()
        {
            var grid = new VisualElement();
            grid.AddToClassList("vnfs-grip-grid");
            grid.pickingMode = PickingMode.Ignore;
            grid.style.flexDirection = new StyleEnum<FlexDirection>(FlexDirection.Row);
            grid.style.alignItems = new StyleEnum<Align>(Align.Center);
            grid.style.justifyContent = new StyleEnum<Justify>(Justify.Center);
            grid.style.marginRight = new StyleLength(9f);
            grid.style.flexShrink = new StyleFloat(0f);
            for (int c = 0; c < 2; c++)
            {
                var col = new VisualElement();
                col.AddToClassList("vnfs-grip-col");
                col.pickingMode = PickingMode.Ignore;
                col.style.flexDirection = new StyleEnum<FlexDirection>(FlexDirection.Column);
                col.style.marginRight = new StyleLength(c == 0 ? 2f : 0f);
                for (int r = 0; r < 3; r++)
                {
                    var dot = new VisualElement();
                    dot.AddToClassList("vnfs-grip-dot");
                    dot.pickingMode = PickingMode.Ignore;
                    dot.style.width = new StyleLength(3f);
                    dot.style.height = new StyleLength(3f);
                    dot.style.borderTopLeftRadius = new StyleLength(2f);
                    dot.style.borderTopRightRadius = new StyleLength(2f);
                    dot.style.borderBottomLeftRadius = new StyleLength(2f);
                    dot.style.borderBottomRightRadius = new StyleLength(2f);
                    dot.style.backgroundColor = new StyleColor(new Color(0.56f, 0.53f, 0.48f, 1f));
                    dot.style.marginBottom = new StyleLength(r < 2 ? 2f : 0f);
                    col.Add(dot);
                }
                grid.Add(col);
            }
            return grid;
        }

        private static VisualElement MakePill(string label, bool active, Action onClick, bool wrapItem = false)
        {
            var p = new VisualElement();
            p.AddToClassList("vnfs-pill");
            if (wrapItem) p.AddToClassList("vnfs-wrap-pill");
            if (active) p.AddToClassList("vnfs-pill-on");
            var l = MakeLabel(label, active ? 700 : 500, "vnfs-pill-txt");
            l.pickingMode = PickingMode.Ignore;
            p.Add(l);
            BindClick(p, onClick, persistent: false);
            return p;
        }

        private static VisualElement MakeActionButton(string label, bool danger, Action onClick)
        {
            var b = new VisualElement();
            b.AddToClassList("vnfs-btn");
            if (danger) b.AddToClassList("vnfs-btn-danger");
            var l = MakeLabel(label, 600, "vnfs-btn-txt");
            l.pickingMode = PickingMode.Ignore;
            b.Add(l);
            BindClick(b, onClick, persistent: false);
            return b;
        }

        // ==================== TAB 1: PHÔNG CHỮ ====================
        private static void BuildFontsTab(VisualElement parent)
        {
            var cfg = FontEngineCore.Config;

            var modeRow = new VisualElement();
            modeRow.AddToClassList("vnfs-seg-row");
            modeRow.Add(MakePill("Đồng bộ 1 font", !cfg.SplitFonts, () =>
            {
                cfg.SplitFonts = false;
                cfg.HeadingFontId = cfg.BodyFontId;
                ApplyAndRefresh($"Chế độ đồng bộ: {FontEngineCore.BodyPreset?.Name}");
            }, wrapItem: true));
            modeRow.Add(MakePill("Tách Tiêu đề / Nội dung", cfg.SplitFonts, () =>
            {
                cfg.SplitFonts = true;
                ApplyAndRefresh("Đã bật tách riêng Font Tiêu đề và Nội dung");
            }, wrapItem: true));
            parent.Add(modeRow);

            if (cfg.SplitFonts)
            {
                var targetRow = new VisualElement();
                targetRow.AddToClassList("vnfs-seg-row");
                targetRow.Add(MakePill($"Tiêu đề: {FontEngineCore.HeadingPreset?.Name}", _editingHeading, () => { _editingHeading = true; OpenPanel(); }, wrapItem: true));
                targetRow.Add(MakePill($"Nội dung: {FontEngineCore.BodyPreset?.Name}", !_editingHeading, () => { _editingHeading = false; OpenPanel(); }, wrapItem: true));
                parent.Add(targetRow);

                var liveBox = new VisualElement();
                liveBox.AddToClassList("vnfs-livebox");
                var headLbl = new Label("#19 BRYAN MBEUMO  •  ĐỘI MỘT  •  TỔNG QUAN");
                headLbl.AddToClassList("vnfs-livebox-head");
                headLbl.AddToClassList("vnfs-keep-font");
                var hFa = FontEngineCore.GetOrCreatePreviewFont(FontEngineCore.HeadingPreset, 700);
                if (hFa != null) headLbl.style.unityFontDefinition = new StyleFontDefinition(hFa);

                var bodyLbl = new Label("Kỹ thuật • Chuyền bóng • Khả năng bật cao • Thể lực tự nhiên • Các cầu thủ trở lại tập luyện.");
                bodyLbl.AddToClassList("vnfs-livebox-body");
                bodyLbl.AddToClassList("vnfs-keep-font");
                var bFa = FontEngineCore.GetOrCreatePreviewFont(FontEngineCore.BodyPreset, 400);
                if (bFa != null) bodyLbl.style.unityFontDefinition = new StyleFontDefinition(bFa);

                liveBox.Add(headLbl);
                liveBox.Add(bodyLbl);
                parent.Add(liveBox);
            }

            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("vnfs-scroll");
            scroll.contentContainer.style.paddingRight = new StyleLength(6f);
            _activeScroll = scroll;

            foreach (var preset in FontEngineCore.Presets)
            {
                var captured = preset;
                bool isHeading = FontEngineCore.HeadingPreset != null && string.Equals(FontEngineCore.HeadingPreset.Id, preset.Id, StringComparison.OrdinalIgnoreCase);
                bool isBody = FontEngineCore.BodyPreset != null && string.Equals(FontEngineCore.BodyPreset.Id, preset.Id, StringComparison.OrdinalIgnoreCase);
                bool isSelected = !cfg.SplitFonts ? isBody : (_editingHeading ? isHeading : isBody);

                var card = new VisualElement();
                card.AddToClassList("vnfs-card");
                if (isSelected) card.AddToClassList("vnfs-card-active");

                var top = new VisualElement();
                top.AddToClassList("vnfs-card-top");
                top.pickingMode = PickingMode.Ignore;

                var left = new VisualElement();
                left.AddToClassList("vnfs-card-left");
                left.pickingMode = PickingMode.Ignore;

                var dot = new VisualElement();
                dot.AddToClassList("vnfs-dot");
                if (isSelected)
                {
                    dot.AddToClassList("vnfs-dot-on");
                    var dotInner = new VisualElement();
                    dotInner.AddToClassList("vnfs-dot-inner");
                    dotInner.pickingMode = PickingMode.Ignore;
                    dot.Add(dotInner);
                }
                dot.pickingMode = PickingMode.Ignore;

                var nameLbl = new Label(preset.Name);
                nameLbl.AddToClassList("vnfs-card-name");
                nameLbl.AddToClassList("vnfs-keep-font");
                nameLbl.pickingMode = PickingMode.Ignore;
                var fa700 = FontEngineCore.GetOrCreatePreviewFont(preset, 700);
                if (fa700 != null) nameLbl.style.unityFontDefinition = new StyleFontDefinition(fa700);

                left.Add(dot);
                left.Add(nameLbl);
                top.Add(left);

                var badges = new VisualElement();
                badges.AddToClassList("vnfs-badges");
                badges.pickingMode = PickingMode.Ignore;

                if (!cfg.SplitFonts && isBody)
                {
                    var b = MakeLabel("ĐANG DÙNG", 700, "vnfs-badge");
                    b.pickingMode = PickingMode.Ignore;
                    badges.Add(b);
                }
                else if (cfg.SplitFonts)
                {
                    if (isHeading) { var bh = MakeLabel("TIÊU ĐỀ", 700, "vnfs-badge"); bh.pickingMode = PickingMode.Ignore; badges.Add(bh); }
                    if (isBody) { var bb = MakeLabel("NỘI DUNG", 700, "vnfs-badge", "vnfs-badge-alt"); bb.pickingMode = PickingMode.Ignore; badges.Add(bb); }
                }
                top.Add(badges);
                card.Add(top);

                var descLbl = MakeLabel(preset.Description, 400, "vnfs-card-desc");
                descLbl.pickingMode = PickingMode.Ignore;
                card.Add(descLbl);

                var previewLbl = new Label("#19 BRYAN MBEUMO  ·  Đội một  ·  Tổng quan  ·  14 15 16");
                previewLbl.AddToClassList("vnfs-preview");
                previewLbl.AddToClassList("vnfs-keep-font");
                previewLbl.pickingMode = PickingMode.Ignore;
                var fa500 = FontEngineCore.GetOrCreatePreviewFont(preset, 500) ?? FontEngineCore.GetOrCreatePreviewFont(preset, 400);
                if (fa500 != null) previewLbl.style.unityFontDefinition = new StyleFontDefinition(fa500);
                card.Add(previewLbl);

                BindClick(card, () =>
                {
                    if (!cfg.SplitFonts)
                    {
                        cfg.BodyFontId = captured.Id;
                        cfg.HeadingFontId = captured.Id;
                        ApplyAndRefresh($"Đã áp dụng tức thì: {captured.Name}");
                    }
                    else if (_editingHeading)
                    {
                        cfg.HeadingFontId = captured.Id;
                        ApplyAndRefresh($"Font Tiêu đề → {captured.Name}");
                    }
                    else
                    {
                        cfg.BodyFontId = captured.Id;
                        ApplyAndRefresh($"Font Nội dung → {captured.Name}");
                    }
                }, persistent: false);

                scroll.Add(card);
            }

            parent.Add(scroll);
            try { scroll.scrollOffset = _savedScrollByTab[0]; } catch { }
        }

        // ==================== TAB 2: GIAO DIỆN ====================
        private static void BuildAppearanceTab(VisualElement parent)
        {
            var cfg = FontEngineCore.Config;
            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("vnfs-scroll");
            scroll.contentContainer.style.paddingRight = new StyleLength(6f);
            _activeScroll = scroll;

            // Group 1: Accent Color + Background + Card Surface
            scroll.Add(MakeLabel("MÀU SẮC & HÌNH NỀN", 700, "vnfs-section-lbl"));
            var g1 = new VisualElement();
            g1.AddToClassList("vnfs-group");

            // 1. Accent Color (visual color swatches!)
            var accRow = new VisualElement();
            accRow.AddToClassList("vnfs-set-row-col");
            accRow.AddToClassList("vnfs-set-row-first");
            accRow.Add(MakeLabel("Màu nhấn chủ đạo (Nút, Viền, Tab đang chọn)", 500, "vnfs-set-label-wrap"));
            var swRow = new VisualElement();
            swRow.AddToClassList("vnfs-swatch-row");
            foreach (var pal in FontEngineCore.AccentPalettes)
            {
                var cap = pal;
                bool on = string.Equals(cfg.AccentId, cap.Id, StringComparison.OrdinalIgnoreCase);
                var sp = new VisualElement();
                sp.AddToClassList("vnfs-swatch-pill");
                if (on) sp.AddToClassList("vnfs-swatch-pill-on");

                var dot = new VisualElement();
                dot.AddToClassList("vnfs-swatch-dot");
                dot.style.backgroundColor = new StyleColor(ParseHex(cap.SwatchHex));
                dot.pickingMode = PickingMode.Ignore;

                var lbl = MakeLabel(cap.Name, on ? 700 : 500, "vnfs-pill-txt");
                lbl.pickingMode = PickingMode.Ignore;

                sp.Add(dot);
                sp.Add(lbl);
                BindClick(sp, () =>
                {
                    cfg.AccentId = cap.Id;
                    ApplyAndRefresh($"Màu nhấn: {cap.Name}");
                }, persistent: false);
                swRow.Add(sp);
            }
            accRow.Add(swRow);
            g1.Add(accRow);

            // 2. Background / Wallpaper Mode
            var bgRow = new VisualElement();
            bgRow.AddToClassList("vnfs-set-row-col");
            bgRow.Add(MakeLabel("Nền giao diện & Ảnh nền (thả ảnh .jpg/.png vào backgrounds)", 500, "vnfs-set-label-wrap"));
            var bgPills = new VisualElement();
            bgPills.AddToClassList("vnfs-swatch-row");
            var builtInBgs = new (string Id, string Name)[]
            {
                ("default", "Gốc Jonukas"),
                ("oled", "OLED Đen"),
                ("charcoal", "Xám than"),
                ("midnight", "Xanh đêm")
            };
            foreach (var b in builtInBgs)
            {
                var cap = b;
                bgPills.Add(MakePill(cap.Name, string.Equals(cfg.BgMode, cap.Id, StringComparison.OrdinalIgnoreCase), () =>
                {
                    cfg.BgMode = cap.Id;
                    ApplyAndRefresh($"Nền giao diện: {cap.Name}");
                }, wrapItem: true));
            }
            foreach (var fn in FontEngineCore.BackgroundFiles)
            {
                var capFn = fn;
                string bgId = "img:" + capFn;
                string nice = FontEngineCore.FormatFolderName(Path.GetFileNameWithoutExtension(capFn));
                if (nice.Length > 20) nice = nice.Substring(0, 19) + "…";
                bgPills.Add(MakePill($"Ảnh: {nice}", string.Equals(cfg.BgMode, bgId, StringComparison.OrdinalIgnoreCase), () =>
                {
                    cfg.BgMode = bgId;
                    // Auto switch to Glass cards if user picks an image while cards are still opaque default, or keep their choice
                    if (cfg.CardStyle == "default") cfg.CardStyle = "glass";
                    ApplyAndRefresh($"Ảnh nền: {capFn}");
                }, wrapItem: true));
            }
            bgRow.Add(bgPills);
            g1.Add(bgRow);

            // 2b. Background Image Dimmer (shown when image background is active)
            if (cfg.BgMode.StartsWith("img:", StringComparison.OrdinalIgnoreCase))
            {
                g1.Add(MakeSettingRow("Độ sáng ảnh nền", false, ctrl =>
                {
                    foreach (int pct in new[] { 35, 55, 75, 90 })
                    {
                        int cap = pct;
                        ctrl.Add(MakePill($"{cap}%", cfg.BgDimPercent == cap, () =>
                        {
                            cfg.BgDimPercent = cap;
                            ApplyAndRefresh($"Độ sáng ảnh nền: {cap}%");
                        }));
                    }
                }));
            }

            // 3. Card Opacity / Surface
            g1.Add(MakeSettingRow("Phong cách khung thẻ", false, ctrl =>
            {
                var opts = new (string Id, string Label)[]
                {
                    ("default", "Gốc"), ("solid", "Đặc tối"), ("glass", "Kính mờ"), ("translucent", "Trong nhẹ")
                };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.CardStyle == cap.Id, () =>
                    {
                        cfg.CardStyle = cap.Id;
                        ApplyAndRefresh($"Khung thẻ: {cap.Label}");
                    }));
                }
            }));

            // 4. Secondary Text Contrast
            g1.Add(MakeSettingRow("Độ sáng chữ phụ", false, ctrl =>
            {
                var opts = new (int Val, string Label)[] { (0, "Chuẩn"), (1, "Sáng vừa"), (2, "Sáng rõ") };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.TextContrast == cap.Val, () =>
                    {
                        cfg.TextContrast = cap.Val;
                        ApplyAndRefresh($"Độ sáng chữ phụ: {cap.Label}");
                    }));
                }
            }));

            scroll.Add(g1);

            // Group 2: Layout, Border Radius, Speed & Tactics Colors
            scroll.Add(MakeLabel("BỐ CỤC, TỐC ĐỘ & CHIẾN THUẬT", 700, "vnfs-section-lbl"));
            var g2 = new VisualElement();
            g2.AddToClassList("vnfs-group");

            // 5. Border Radius
            g2.Add(MakeSettingRow("Bo góc thẻ & nút", true, ctrl =>
            {
                var opts = new (string Id, string Label)[]
                {
                    ("default", "Gốc"), ("sharp", "Vuông"), ("medium", "Vừa"), ("rounded", "Bo tròn")
                };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.CardRadius == cap.Id, () =>
                    {
                        cfg.CardRadius = cap.Id;
                        ApplyAndRefresh($"Bo góc: {cap.Label}");
                    }));
                }
            }));

            // 6. Tile & Table Density
            g2.Add(MakeSettingRow("Độ gọn thẻ & bảng", false, ctrl =>
            {
                var opts = new (int Val, string Label)[] { (0, "Gọn"), (1, "Chuẩn"), (2, "Thoáng") };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.TableDensity == cap.Val, () =>
                    {
                        cfg.TableDensity = cap.Val;
                        ApplyAndRefresh($"Độ gọn thẻ & bảng: {cap.Label}");
                    }));
                }
            }));

            // 7. Fast UI / No Fade
            g2.Add(MakeSettingRow("Tốc độ hiệu ứng UI", false, ctrl =>
            {
                var opts = new (int Val, string Label)[] { (0, "Chuẩn"), (1, "Nhanh"), (2, "Tức thì") };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.FastUi == cap.Val, () =>
                    {
                        cfg.FastUi = cap.Val;
                        ApplyAndRefresh($"Tốc độ chuyển cảnh: {cap.Label}");
                    }));
                }
            }));

            // 8. Tactics Position Line Colors
            g2.Add(MakeSettingRow("Màu 5 tuyến Chiến thuật", false, ctrl =>
            {
                var opts = new (string Id, string Label)[]
                {
                    ("default", "Gốc"), ("vibrant", "Rực rõ"), ("classic", "Cổ điển"), ("pastel", "Tối giản")
                };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.TacticsPalette == cap.Id, () =>
                    {
                        cfg.TacticsPalette = cap.Id;
                        ApplyAndRefresh($"Màu tuyến Chiến thuật: {cap.Label}");
                    }));
                }
            }));

            scroll.Add(g2);
            parent.Add(scroll);
            try { scroll.scrollOffset = _savedScrollByTab[1]; } catch { }
        }

        // ==================== TAB 3: TINH CHỈNH & PHÍM TẮT ====================
        private static void BuildTweaksTab(VisualElement parent)
        {
            var cfg = FontEngineCore.Config;
            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("vnfs-scroll");
            scroll.contentContainer.style.paddingRight = new StyleLength(6f);
            _activeScroll = scroll;

            scroll.Add(MakeLabel("TINH CHỈNH HIỂN THỊ CHỮ", 700, "vnfs-section-lbl"));
            var g1 = new VisualElement();
            g1.AddToClassList("vnfs-group");

            // Font Scale (85% .. 120%, step 5%)
            g1.Add(MakeSettingRow("Cỡ chữ toàn game", true, ctrl =>
            {
                ctrl.Add(MakeStepButton("−", () =>
                {
                    float next = Mathf.Round((cfg.FontScale - 0.05f) * 20f) / 20f;
                    cfg.FontScale = Mathf.Clamp(next, 0.85f, 1.20f);
                    ApplyAndRefresh($"Cỡ chữ: {Mathf.RoundToInt(cfg.FontScale * 100)}%");
                }));
                ctrl.Add(MakeLabel($"{Mathf.RoundToInt(cfg.FontScale * 100)}%", 700, "vnfs-step-val"));
                ctrl.Add(MakeStepButton("+", () =>
                {
                    float next = Mathf.Round((cfg.FontScale + 0.05f) * 20f) / 20f;
                    cfg.FontScale = Mathf.Clamp(next, 0.85f, 1.20f);
                    ApplyAndRefresh($"Cỡ chữ: {Mathf.RoundToInt(cfg.FontScale * 100)}%");
                }));
            }));

            // Weight Boost (shifts real static TTF weight slots: 400->500->600->700)
            g1.Add(MakeSettingRow("Độ đậm chữ", false, ctrl =>
            {
                var opts = new (int Val, string Label)[] { (0, "Chuẩn"), (1, "Đậm rõ"), (2, "Siêu đậm") };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, cfg.WeightBoost == cap.Val, () =>
                    {
                        cfg.WeightBoost = cap.Val;
                        ApplyAndRefresh($"Độ đậm chữ: {cap.Label}");
                    }));
                }
            }));

            // Letter Spacing
            g1.Add(MakeSettingRow("Giãn chữ (px)", false, ctrl =>
            {
                var opts = new (float Val, string Label)[]
                {
                    (-0.5f, "-0.5"), (0.0f, "0"), (0.5f, "+0.5"), (1.0f, "+1.0")
                };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, Math.Abs(cfg.LetterSpacing - cap.Val) < 0.05f, () =>
                    {
                        cfg.LetterSpacing = cap.Val;
                        ApplyAndRefresh($"Giãn chữ: {cap.Label}px");
                    }));
                }
            }));

            // Line Height
            g1.Add(MakeSettingRow("Giãn dòng", false, ctrl =>
            {
                var opts = new (float Val, string Label)[]
                {
                    (0.95f, "95%"), (1.00f, "100%"), (1.08f, "108%"), (1.15f, "115%")
                };
                foreach (var o in opts)
                {
                    var cap = o;
                    ctrl.Add(MakePill(cap.Label, Math.Abs(cfg.LineHeight - cap.Val) < 0.02f, () =>
                    {
                        cfg.LineHeight = cap.Val;
                        ApplyAndRefresh($"Giãn dòng: {cap.Label}");
                    }));
                }
            }));

            scroll.Add(g1);

            scroll.Add(MakeLabel("CỬA SỔ & PHÍM TẮT", 700, "vnfs-section-lbl"));
            var g2 = new VisualElement();
            g2.AddToClassList("vnfs-group");

            g2.Add(MakeSettingRow("Hiện nút Aa trên thanh trên", true, ctrl =>
            {
                ctrl.Add(MakePill("Bật", cfg.ShowTopBarButton, () =>
                {
                    cfg.ShowTopBarButton = true;
                    cfg.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                    var main = FindMainRoot();
                    if (main != null) SyncTopBarButtonVisibility(main);
                    OpenPanel("Đã bật nút Aa trên thanh trên cùng.");
                }));
                ctrl.Add(MakePill("Tắt", !cfg.ShowTopBarButton, () =>
                {
                    cfg.ShowTopBarButton = false;
                    cfg.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                    var main = FindMainRoot();
                    if (main != null) SyncTopBarButtonVisibility(main);
                    OpenPanel($"Đã ẩn nút Aa (mở bằng phím {cfg.Hotkey} hoặc menu Cài đặt).");
                }));
            }));

            g2.Add(MakeSettingRow("Cỡ icon thanh trên (Jonukas & Aa)", false, ctrl =>
            {
                foreach (int sz in new[] { 14, 16, 18, 20, 24 })
                {
                    int cap = sz;
                    ctrl.Add(MakePill($"{cap}px", cfg.TopBarIconSize == cap, () =>
                    {
                        cfg.TopBarIconSize = cap;
                        cfg.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                        var main = FindMainRoot();
                        if (main != null) SyncTopBarIconSizes(main);
                        OpenPanel($"Cỡ icon thanh trên (Jonukas & Aa): {cap}px");
                    }));
                }
            }));

            g2.Add(MakeSettingRow("Đồng bộ kiểu menu Jonukas (F10)", false, ctrl =>
            {
                ctrl.Add(MakePill("Bật", cfg.SyncJonukasMenuStyle, () =>
                {
                    cfg.SyncJonukasMenuStyle = true;
                    cfg.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                    var main = FindMainRoot();
                    if (main != null) SyncJonukasPanelStyle(main);
                    OpenPanel("Đã đồng bộ giao diện menu Jonukas theo FM27 UI & Font.");
                }));
                ctrl.Add(MakePill("Tắt", !cfg.SyncJonukasMenuStyle, () =>
                {
                    cfg.SyncJonukasMenuStyle = false;
                    cfg.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                    var main = FindMainRoot();
                    if (main != null) SyncJonukasPanelStyle(main, triggerRestoreLook: true);
                    OpenPanel("Đã trả menu Jonukas về giao diện gốc của skin.");
                }));
            }));

            g2.Add(MakeSettingRow("Phím tắt mở nhanh", false, ctrl =>
            {
                foreach (var hk in new[] { "F6", "F7", "F8", "F12", "None" })
                {
                    var cap = hk;
                    string lbl = cap == "None" ? "Tắt" : cap;
                    bool on = string.Equals(cfg.Hotkey, cap, StringComparison.OrdinalIgnoreCase);
                    ctrl.Add(MakePill(lbl, on, () =>
                    {
                        cfg.Hotkey = cap;
                        cfg.Save(Plugin.ConfigFile, Plugin.LegacySelectionFile);
                        OpenPanel(cap == "None" ? "Đã tắt phím tắt mở nhanh." : $"Phím tắt mở nhanh: {cap}");
                    }));
                }
            }));

            scroll.Add(g2);

            var hint = MakeLabel("Mẹo: Kéo thanh tiêu đề để di chuyển cửa sổ, nhấp đúp thanh tiêu đề để đưa về vị trí mặc định. Màu chỉ số 1–20 dùng bảng nhỏ giọt F10 của Jonukas.", 400, "vnfs-set-sub");
            hint.style.marginLeft = new StyleLength(2f);
            scroll.Add(hint);

            parent.Add(scroll);
            try { scroll.scrollOffset = _savedScrollByTab[2]; } catch { }
        }

        private static VisualElement MakeSettingRow(string labelText, bool first, Action<VisualElement> populateControls)
        {
            var row = new VisualElement();
            row.AddToClassList("vnfs-set-row");
            if (first) row.AddToClassList("vnfs-set-row-first");

            var lbl = MakeLabel(labelText, 500, "vnfs-set-label");
            var ctrl = new VisualElement();
            ctrl.AddToClassList("vnfs-set-ctrl");
            populateControls(ctrl);

            row.Add(lbl);
            row.Add(ctrl);
            return row;
        }

        private static VisualElement MakeStepButton(string sym, Action onClick)
        {
            var b = new VisualElement();
            b.AddToClassList("vnfs-step-btn");
            var l = MakeLabel(sym, 700, "vnfs-btn-txt");
            l.pickingMode = PickingMode.Ignore;
            b.Add(l);
            BindClick(b, onClick, persistent: false);
            return b;
        }
    }

    public class FontSwitcherBehaviour : MonoBehaviour
    {
        public FontSwitcherBehaviour(IntPtr ptr) : base(ptr) { }

        private void Update()
        {
            FontSwitcherUI.Tick();
        }
    }
}
