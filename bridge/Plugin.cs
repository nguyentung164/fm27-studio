using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Threading;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;
using UnityEngine;

[assembly: InternalsVisibleTo("BridgeTests")]

namespace FM27StudioBridge
{
    [BepInPlugin("com.nqt.fm27.studiobridge", "FM27 Studio Bridge", "7.4.0")]
    public class Plugin : BasePlugin
    {
        internal const string BridgeVersion = "7.4.0";
        internal static readonly string[] BridgeCapabilities = GetCapabilities(Win32RamAccessor.Supported);

        internal static string[] GetCapabilities(bool supportsRam) => new[]
        {
            "date", "color", "dynamic_ref", "batch_set", "reactive_readback",
            "nations", "teams", "staff", "search", "field_meta", "field_optional",
            "event", "move", "national_team", "tables", "dbrecord_picker",
            "future_transfer", "loan_clauses", "swap", "canonical_action",
            "person_stats", "youth_intake", "shortlists", "scout_pro",
            "coaching_stars", "club_audit", "similar_players", "opposition_scout",
            "smart_scout", "bargains", "extended_db_tables", "tactics",
            "datahub", "live_match", "finances", "dynamics", "fixtures", "game_images",
            "multi_write_refresh", "turbo_write_refresh", "hybrid_ram_turbo",
            "ram_direct_batch", "ram_world_scanner",
            "ram_tactics_read", "ram_dynamics_read", "ram_staff_read", "ram_opposition_read",
            "ram_circuit_breaker", "cooperative_cancel", "bridge_logs",
            "fortress_safety", "read_only_lock", "ram_write_killswitch",
            "save_guid_write_guard", "csrf_origin_guard",
            "native_read_gate", "bindable_window_throttle",
            "ram_stadium_stands", "ram_club_teams", "nation_dual_football",
            "person_newgen", "person_interested_clubs", "release_on_free",
            "ram_languages", "bulk_add_language", "contextual_db_search",
            "ram_injuries", "ram_club_finances", "ram_person_intel",
            "ram_contract_clauses", "ram_release_clauses", "ram_nation_clubs",
            "ram_enforce_exact", "auto_sim", "game_lifecycle",
            "match_maps_pro", "transfer_intel_pro", "training_pro",
            "secret_intel_radar", "club_governance_pro", "touchline_console",
            "portal_inbox_pro"
        }.Where(name => supportsRam || (name != "hybrid_ram_turbo" &&
            !name.StartsWith("ram_", StringComparison.Ordinal))).ToArray();
        private const long MaxLogFileBytes = 2L * 1024L * 1024L;
        internal static ManualLogSource Logger;
        internal static string LogFilePath;
        private static readonly object _logLock = new object();

        public override void Load()
        {
            Logger = Log;
            LogFilePath = Path.Combine(Paths.BepInExRootPath, "FM27StudioBridge.log");
            RotateLogIfNeeded(LogFilePath);
            WriteLog("============================================================");
            WriteLog($"FM27 Studio Bridge v{BridgeVersion} loading...");
            try
            {
                AddComponent<BridgeBehaviour>();
                WriteLog("BridgeBehaviour attached! Initializing HTTP API at http://127.0.0.1:27027/api/...");
            }
            catch (Exception ex)
            {
                WriteLog("ERROR in Plugin.Load: " + ex);
            }
        }

        internal static void RotateLogIfNeeded(string logPath, long maxBytes = MaxLogFileBytes)
        {
            if (string.IsNullOrEmpty(logPath)) return;
            lock (_logLock)
            {
                try
                {
                    if (!File.Exists(logPath)) return;
                    var info = new FileInfo(logPath);
                    if (info.Length <= maxBytes) return;
                    string backupPath = logPath + ".old";
                    if (File.Exists(backupPath))
                    {
                        try { File.Delete(backupPath); } catch { }
                    }
                    File.Move(logPath, backupPath);
                }
                catch { }
            }
        }

        internal static void WriteLog(string msg)
        {
            string line = $"[{System.DateTime.Now:HH:mm:ss.fff}] {msg}";
            lock (_logLock)
            {
                try { Logger?.LogInfo(msg); } catch { }
                try
                {
                    if (!string.IsNullOrEmpty(LogFilePath))
                        File.AppendAllText(LogFilePath, line + Environment.NewLine, Encoding.UTF8);
                }
                catch { }
            }
        }
    }

    public class BridgeBehaviour : MonoBehaviour
    {
        public BridgeBehaviour(IntPtr ptr) : base(ptr) { }
        public void Start() => BridgeController.Instance.OnStart();
        public void Update() => BridgeController.Instance.OnUpdate();
        public void OnDestroy() => BridgeController.Instance.OnDestroy();
    }

    internal sealed partial class BridgeController
    {
        internal static readonly BridgeController Instance = new BridgeController();

        private const int MaxActionsPerFrame = 256;
        private const int SettleDebounceMs = 30;
        private const int EmptyCallbackSettleMs = 45;
        private const int SectionsSettleDebounceMs = 70;
        private const int EntityLoadWatchdogMs = 22000;
        private const int MaxActiveSessions = 8;
        private const int MaxEntityCacheSize = 2500;
        private const int MaxFieldMapSize = 20000;
        private const int MaxTableMapSize = 2000;
        private const int MaxRowMapSize = 10000;
        private const int MaxTableRows = 120;
        private const int MaxLeavesPerSection = 250;
        private const int MaxRequestBodyBytes = 4 * 1024 * 1024;
        private const int MaxFieldMetaOptions = 500;
        private const int NationScanCount = 256;
        private const int NationScanBatchSize = 64;

        private readonly ConcurrentQueue<Action> _mainQueue = new ConcurrentQueue<Action>();
        private readonly List<DelayedTask> _delayed = new List<DelayedTask>();
        private readonly object _delayedLock = new object();

        private HttpListener _http;
        private Thread _httpThread;
        private HttpBindRetryCoordinator _httpBindRetry;
        private volatile bool _running = true;

        private BindingSubsystem _bindings;
        private GameInteropSubsystem _interop;
        private Il2CppSystem.Object _ownerToken;

        private readonly object _sessionLock = new object();
        private readonly LinkedList<EntitySession> _sessionLru = new LinkedList<EntitySession>();
        private readonly Dictionary<string, LinkedListNode<EntitySession>> _sessionByKey = new Dictionary<string, LinkedListNode<EntitySession>>(StringComparer.Ordinal);
        private readonly SessionEvictionTracker _evictionTracker = new SessionEvictionTracker(256);

        private BindingScope _pinned = new BindingScope();
        private readonly ConcurrentDictionary<string, InteropReference> _entityCache = new ConcurrentDictionary<string, InteropReference>();
        private readonly ConcurrentQueue<string> _entityCacheOrder = new ConcurrentQueue<string>();
        private readonly ConcurrentDictionary<string, FieldRecord> _fieldMap = new ConcurrentDictionary<string, FieldRecord>();
        private readonly ConcurrentDictionary<string, TableRecord> _tableMap = new ConcurrentDictionary<string, TableRecord>();
        private readonly ConcurrentDictionary<string, RowRecord> _rowMap = new ConcurrentDictionary<string, RowRecord>();
        private readonly ConcurrentDictionary<string, uint> _propIdCache = new ConcurrentDictionary<string, uint>(StringComparer.Ordinal);
        private readonly ConcurrentDictionary<int, InteropReference> _clubTeamsCache = new ConcurrentDictionary<int, InteropReference>();

        private readonly Queue<Action> _entityLoadQueue = new Queue<Action>();
        private bool _entityLoadBusy = false;

        private readonly Queue<Action> _searchQueue = new Queue<Action>();
        private bool _searchBusy = false;

        private readonly Queue<Action> _shortlistQueue = new Queue<Action>();
        private bool _shortlistBusy = false;

        private readonly Queue<Action> _writeQueue = new Queue<Action>();
        private bool _writeBusy = false;

        private int _tempCounter = 0;
        private long _entitySessionCounter = 0;
        private long _activeEditorSessionId = 0;
        private long _fieldCounter = 0;
        private long _tableCounter = 0;
        private long _rowCounter = 0;
        private int _saveGuid = 0;
        private int _saveGeneration = 0;
        private bool _wasInSave = false;

        private long _cachedClubUid = 0;
        private long _cachedManagerUid = 0;
        private long _cachedCaptainUid = 0;
        private InteropReference _cachedMgrRef = null;
        private InteropReference _cachedTeamRef = null;
        private InteropReference _cachedClubRef = null;
        private InteropReference _cachedSearchRef = null;
        private string _cachedGameDateIso = "";
        private static long _cachedGameDateTickMs = 0L;

        private static long GetGameDateTickMs()
        {
            long t = Environment.TickCount64;
            return t > 0L ? t : 1L;
        }

        private void SetCachedGameDateIso(string iso)
        {
            if (!string.IsNullOrEmpty(iso))
            {
                _cachedGameDateIso = iso;
                _cachedGameDateTickMs = GetGameDateTickMs();
            }
            else
            {
                _cachedGameDateIso = "";
                _cachedGameDateTickMs = 0L;
            }
        }

        private void ClearCachedGameDateIso()
        {
            _cachedGameDateIso = "";
            _cachedGameDateTickMs = 0L;
        }

        private string _nationsCacheJson = null;
        private int _nationsCacheSaveGuid = 0;
        private List<Action<string>> _nationsInFlight = null;
        private int _clubTeamsCacheSaveGuid = 0;
        private readonly HybridRamEngine _ramEngine = new HybridRamEngine();
        private readonly Dictionary<long, DelayedTask> _ramUiRefreshTimers = new Dictionary<long, DelayedTask>();
        private readonly ConcurrentDictionary<string, long> _cancelledReqIds = new ConcurrentDictionary<string, long>(StringComparer.Ordinal);
        private volatile bool _readOnlyMode;
        private NativeReadConcurrencyGate _nativeReadGate;
        private TransientBindSlotPool _transientBindPool;
        private List<Action<string>> _statusInFlightWaiters = null;
        private long _statusCoalescedCount = 0;

        private const string ReadOnlyModeErrorJson =
            "{\"ok\":false,\"code\":\"read_only_mode\",\"error\":\"Chế độ Chỉ Đọc đang bật — mọi thao tác ghi đã bị khóa an toàn.\"}";
        private const string SaveChangedErrorJson =
            "{\"ok\":false,\"code\":\"save_changed\",\"error\":\"File save FM27 vừa thay đổi hoặc chưa nạp xong — đã hủy ghi an toàn (0 byte).\"}";

        internal static bool IsNativeReadEndpointPath(string path)
        {
            switch (path)
            {
                case "/":
                case "/status":
                case "/api/status":
                case "/api/teams":
                case "/api/squad":
                case "/api/staff":
                case "/api/nations":
                case "/api/viewed":
                case "/api/entity":
                case "/api/scan":
                case "/api/scout":
                case "/api/search":
                case "/api/db-search":
                case "/api/db-tables":
                case "/api/table":
                case "/api/field/meta":
                case "/api/person/stats":
                case "/api/youth-intake":
                case "/api/shortlists":
                case "/api/club/audit":
                case "/api/similar":
                case "/api/opposition":
                case "/api/bargains":
                case "/api/tactics":
                case "/api/partnerships":
                case "/api/datahub":
                case "/api/match/live":
                case "/api/finances":
                case "/api/dynamics":
                case "/api/fixtures":
                case "/api/forced-results":
                case "/api/store":
                case "/api/club/extras":
                case "/api/ram/tables/status":
                case "/api/ram/entity/search":
                case "/api/ram/stadium/detail":
                case "/api/ram/club/teams":
                case "/api/ram/languages":
                case "/api/ram/person/languages":
                case "/api/ram/injuries":
                case "/api/ram/club/finances":
                case "/api/ram/person/intel":
                case "/api/sim/state":
                case "/api/analytics/match-maps":
                case "/api/transfers/intel":
                case "/api/training/pro":
                case "/api/intel/radar":
                case "/api/intel/work-permit":
                case "/api/intel/fixture-conditions":
                case "/api/club/governance":
                case "/api/match/dugout":
                case "/api/inbox/messages":
                    return true;
                default:
                    return false;
            }
        }

        internal static bool IsMutatingEndpointPath(string path)
        {
            switch (path)
            {
                case "/api/field/set":
                case "/api/field/set-record":
                case "/api/field/optional":
                case "/api/fields/batch":
                case "/api/action":
                case "/api/event":
                case "/api/move":
                case "/api/swap":
                case "/api/table/row":
                case "/api/forced-results/mutate":
                case "/api/game/run-to-date":
                case "/api/store/unlock":
                case "/api/shortlists/manage":
                case "/api/leagues/manage":
                case "/api/tactics/edit":
                case "/api/partnerships/set":
                case "/api/dynamics/edit":
                case "/api/finances/edit":
                case "/api/training/action":
                case "/api/squad/number":
                case "/api/youth/boost":
                case "/api/transfers/action":
                case "/api/interactions/action":
                case "/api/scouting/action":
                case "/api/world/action":
                case "/api/ram/stadium/stands":
                case "/api/ram/club/team/action":
                case "/api/bulk/add-language":
                case "/api/sim/continue":
                case "/api/sim/instant-result":
                case "/api/sim/holiday":
                case "/api/sim/resolve-task":
                case "/api/sim/news-respond":
                case "/api/sim/detail-levels":
                case "/api/sim/responsibilities":
                case "/api/sim/live-match-assist":
                case "/api/sim/autopilot/start":
                case "/api/sim/autopilot/resume":
                case "/api/sim/load-last-save":
                case "/api/transfers/intel/action":
                case "/api/training/pro/action":
                case "/api/intel/action":
                case "/api/club/governance/action":
                case "/api/setpieces/sync":
                case "/api/match/touchline-action":
                case "/api/inbox/respond":
                case "/api/inbox/action":
                    return true;
                default:
                    return false;
            }
        }

        private bool TryCheckWriteSaveGuid(string body, out string errJson)
        {
            errJson = null;
            if (WriteSafetyGuard.TryExtractExpectedSaveGuid(body, out int expectedGuid)
                && WriteSafetyGuard.IsSaveGuidMismatch(expectedGuid, _saveGuid))
            {
                errJson = SaveChangedErrorJson;
                return false;
            }
            return true;
        }

        private string BuildSafetyFragmentJson()
        {
            return $"{{\"readOnlyMode\":{(_readOnlyMode ? "true" : "false")},\"ramWritesDisabled\":{(_ramEngine.RamWritesDisabled ? "true" : "false")}}}";
        }

        private string BuildSafetyJson()
        {
            return $"{{\"ok\":true,\"readOnlyMode\":{(_readOnlyMode ? "true" : "false")},\"ramWritesDisabled\":{(_ramEngine.RamWritesDisabled ? "true" : "false")}}}";
        }

        private string HandlePostSafety(string body)
        {
            if (!string.IsNullOrWhiteSpace(body))
            {
                if (!MiniJson.TryParseFlatObject(body, out var dict, out string parseErr))
                    return $"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}";

                if (dict.TryGetValue("readOnlyMode", out string roRaw) && !string.IsNullOrWhiteSpace(roRaw))
                {
                    if (!MoveValidationHelper.TryParseOptionalBool(roRaw, "readOnlyMode", out bool? roVal, out string roErr))
                        return $"{{\"ok\":false,\"error\":{MiniJson.Esc(roErr)}}}";
                    if (roVal.HasValue)
                        _readOnlyMode = roVal.Value;
                }

                if (dict.TryGetValue("ramWritesDisabled", out string rwdRaw) && !string.IsNullOrWhiteSpace(rwdRaw))
                {
                    if (!MoveValidationHelper.TryParseOptionalBool(rwdRaw, "ramWritesDisabled", out bool? rwdVal, out string rwdErr))
                        return $"{{\"ok\":false,\"error\":{MiniJson.Esc(rwdErr)}}}";
                    if (rwdVal.HasValue)
                        _ramEngine.RamWritesDisabled = rwdVal.Value;
                }

                Plugin.WriteLog($"[Safety] Updated locks -> readOnlyMode={_readOnlyMode}, ramWritesDisabled={_ramEngine.RamWritesDisabled}");
            }

            return BuildSafetyJson();
        }

        public void OnStart()
        {
            Plugin.WriteLog($"BridgeController.OnStart() v{Plugin.BridgeVersion}");
            try
            {
                _nativeReadGate = new NativeReadConcurrencyGate(
                    NativeReadConcurrencyGate.DefaultMaxQueued,
                    NativeReadConcurrencyGate.DefaultWatchdogMs,
                    next => _mainQueue.Enqueue(next),
                    (ms, cb) =>
                    {
                        var dt = RunDelayed(ms, cb);
                        return () => { dt.Cancelled = true; };
                    },
                    Plugin.WriteLog);
                _transientBindPool = new TransientBindSlotPool(
                    TransientBindSlotPool.DefaultMaxConcurrent,
                    next => _mainQueue.Enqueue(next));
                _ownerToken = new Il2CppSystem.Object();
                _ramEngine.WarmupInBackground();
                _httpBindRetry = new HttpBindRetryCoordinator(
                    StartHttpServer,
                    (ms, cb) =>
                    {
                        var dt = RunDelayed(ms, cb);
                        return () => { dt.Cancelled = true; };
                    },
                    Plugin.WriteLog);
                _httpBindRetry.TryStartOrScheduleRetry();
            }
            catch (Exception ex) { Plugin.WriteLog("OnStart error: " + ex); }
        }

        private void HandleStatusCoalesced(Func<bool> isCancelled, Action<string> onDone)
        {
            if (_statusInFlightWaiters != null)
            {
                Interlocked.Increment(ref _statusCoalescedCount);
                _statusInFlightWaiters.Add(onDone);
                return;
            }

            var waiters = new List<Action<string>>(4) { onDone };
            _statusInFlightWaiters = waiters;

            Action<string> deliverAll = json =>
            {
                var targets = _statusInFlightWaiters;
                _statusInFlightWaiters = null;
                if (targets == null) return;
                for (int i = 0; i < targets.Count; i++)
                {
                    try { targets[i]?.Invoke(json); } catch { }
                }
            };

            if (_nativeReadGate != null)
            {
                _nativeReadGate.Enqueue(
                    isCancelled,
                    releaseRead =>
                    {
                        HandleStatus(res =>
                        {
                            releaseRead();
                            deliverAll(res);
                        });
                    },
                    abortedJson => deliverAll(abortedJson));
            }
            else
            {
                HandleStatus(deliverAll);
            }
        }

        // ==================== GET /api/logs (v6.3.0 Tail Bridge Log) ====================
        private static string BuildBridgeLogsJson(int tailRaw)
        {
            int tail = tailRaw <= 0 ? 60 : Math.Min(tailRaw, 200);
            string logPath = Plugin.LogFilePath ?? "";
            var lines = new List<string>();
            try
            {
                if (!string.IsNullOrEmpty(logPath) && File.Exists(logPath))
                {
                    using (var fs = new FileStream(logPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    using (var sr = new StreamReader(fs, Encoding.UTF8))
                    {
                        var ring = new Queue<string>(tail + 1);
                        string line;
                        while ((line = sr.ReadLine()) != null)
                        {
                            if (ring.Count >= tail) ring.Dequeue();
                            ring.Enqueue(line);
                        }
                        lines.AddRange(ring);
                    }
                }
            }
            catch (Exception ex)
            {
                return $"{{\"ok\":false,\"count\":0,\"logPath\":{MiniJson.Esc(logPath)},\"lines\":[],\"error\":{MiniJson.Esc(ex.Message)}}}";
            }

            var sb = new StringBuilder(256 + lines.Count * 96);
            sb.Append("{\"ok\":true,\"count\":");
            sb.Append(MiniJson.Num(lines.Count));
            sb.Append(",\"logPath\":");
            sb.Append(MiniJson.Esc(logPath));
            sb.Append(",\"lines\":[");
            for (int i = 0; i < lines.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(lines[i]));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        // ==================== POST /api/cancel (v6.3.0 Cooperative Request Cancellation) ====================
        private string RegisterCooperativeCancel(string reqId)
        {
            string id = (reqId ?? "").Trim();
            if (string.IsNullOrEmpty(id))
                return "{\"ok\":false,\"error\":\"Missing 'id' parameter\"}";

            long now = Environment.TickCount64;
            _cancelledReqIds[id] = now;
            if (_cancelledReqIds.Count > 256)
            {
                foreach (var kv in _cancelledReqIds)
                {
                    if (now - kv.Value > 60000L)
                        _cancelledReqIds.TryRemove(kv.Key, out _);
                }
            }
            return $"{{\"ok\":true,\"cancelled\":true,\"id\":{MiniJson.Esc(id)}}}";
        }

        public void OnDestroy()
        {
            _running = false;
            try { _httpBindRetry?.Stop(); } catch { }
            try { _http?.Stop(); } catch { }
            try { _http?.Close(); } catch { }
            DisposeAllSessions();
            try { _pinned.Dispose(_bindings); } catch { }
            _entityCache.Clear();
            _clubTeamsCache.Clear();
            _fieldMap.Clear();
            _tableMap.Clear();
            _rowMap.Clear();
            _cachedMgrRef = null;
            _cachedTeamRef = null;
            _cachedClubRef = null;
            _cachedSearchRef = null;
            _ramEngine?.InvalidateExtendedCaches();
            ClearCachedGameDateIso();
            ResetAutoSimOnSaveChange();
            _nationsCacheJson = null;
            _nationsCacheSaveGuid = 0;
            _ramUiRefreshTimers.Clear();
            lock (_delayedLock) { _delayed.Clear(); }
        }

        public void OnUpdate()
        {
            long now = System.DateTime.UtcNow.Ticks;
            List<DelayedTask> dueTasks = null;
            lock (_delayedLock)
            {
                if (_delayed.Count > 0)
                {
                    for (int i = _delayed.Count - 1; i >= 0; i--)
                    {
                        var item = _delayed[i];
                        if (item.Cancelled)
                        {
                            _delayed.RemoveAt(i);
                        }
                        else if (item.DueTicks <= now)
                        {
                            if (dueTasks == null) dueTasks = new List<DelayedTask>();
                            dueTasks.Add(item);
                            _delayed.RemoveAt(i);
                        }
                    }
                }
            }

            if (dueTasks != null)
            {
                for (int i = dueTasks.Count - 1; i >= 0; i--)
                {
                    var task = dueTasks[i];
                    _mainQueue.Enqueue(() =>
                    {
                        if (!task.Cancelled)
                            task.Callback();
                    });
                }
            }

            int n = 0;
            while (n < MaxActionsPerFrame && _mainQueue.TryDequeue(out var act))
            {
                n++;
                try { act(); }
                catch (Exception ex) { Plugin.WriteLog("MainQueue error: " + ex); }
            }

            TickAutoPilot();
        }

        private DelayedTask RunDelayed(int ms, Action act)
        {
            long due = System.DateTime.UtcNow.Ticks + Math.Max(0, ms) * TimeSpan.TicksPerMillisecond;
            var task = new DelayedTask { DueTicks = due, Callback = act, Cancelled = false };
            lock (_delayedLock)
            {
                _delayed.Add(task);
            }
            return task;
        }

        private bool EnsureSubsystems(out string error)
        {
            error = null;
            if (_bindings != null && _interop != null) return true;
            try
            {
                var list = GameSubsystems.s_subsystems;
                if (list == null) { error = "GameSubsystems.s_subsystems is null"; return false; }
                for (int i = 0; i < list.Count; i++)
                {
                    var obj = list[i]?.TryCast<Il2CppSystem.Object>();
                    if (obj == null) continue;
                    if (_bindings == null) _bindings = obj.TryCast<BindingSubsystem>();
                    if (_interop == null) _interop = obj.TryCast<GameInteropSubsystem>();
                }
                if (_bindings == null) { error = "BindingSubsystem not ready"; return false; }
                if (_interop == null) { error = "GameInteropSubsystem not ready"; return false; }
                return true;
            }
            catch (Exception ex) { error = ex.Message; return false; }
        }

        private uint GetCachedPropertyId(string propName)
        {
            if (string.IsNullOrEmpty(propName)) return 0;
            if (_propIdCache.TryGetValue(propName, out uint cached) && cached != 0)
                return cached;

            try
            {
                var set = SI.Bindable.Reference.Core.PropertyIdentifierSet.Instance;
                if (set != null)
                {
                    var span = Il2CppSystem.MemoryExtensions.AsSpan(propName);
                    if (set.HasID(span))
                    {
                        uint id = set.GetID(span).ID;
                        if (id != 0)
                        {
                            _propIdCache[propName] = id;
                            return id;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"GetCachedPropertyId('{propName}') error: {ex.Message}");
            }
            return 0;
        }

        private void RegisterSession(EntitySession session)
        {
            List<EntitySession> toDispose = null;
            lock (_sessionLock)
            {
                if (_sessionByKey.TryGetValue(session.CanonicalId, out var existingNode))
                {
                    _sessionLru.Remove(existingNode);
                    _sessionByKey.Remove(session.CanonicalId);
                    toDispose = new List<EntitySession> { existingNode.Value };
                }

                var newNode = _sessionLru.AddFirst(session);
                _sessionByKey[session.CanonicalId] = newNode;

                while (_sessionLru.Count > MaxActiveSessions)
                {
                    var oldest = _sessionLru.Last;
                    if (oldest == null) break;
                    _sessionLru.RemoveLast();
                    _sessionByKey.Remove(oldest.Value.CanonicalId);
                    if (toDispose == null) toDispose = new List<EntitySession>();
                    toDispose.Add(oldest.Value);
                }
            }

            if (toDispose != null)
            {
                for (int i = 0; i < toDispose.Count; i++)
                {
                    _evictionTracker.RecordEvicted(toDispose[i].SessionId);
                    toDispose[i].Dispose(_bindings, _fieldMap, _tableMap, _rowMap);
                }
            }
        }

        private void TouchSession(EntitySession session)
        {
            if (session == null || session.IsDisposed) return;
            lock (_sessionLock)
            {
                if (_sessionByKey.TryGetValue(session.CanonicalId, out var node) && ReferenceEquals(node.Value, session))
                {
                    if (!ReferenceEquals(_sessionLru.First, node))
                    {
                        _sessionLru.Remove(node);
                        _sessionLru.AddFirst(node);
                    }
                }
            }
        }

        private void RemoveAndDisposeSession(EntitySession session)
        {
            if (session == null) return;
            lock (_sessionLock)
            {
                if (_sessionByKey.TryGetValue(session.CanonicalId, out var node) && ReferenceEquals(node.Value, session))
                {
                    _sessionLru.Remove(node);
                    _sessionByKey.Remove(session.CanonicalId);
                }
            }
            _evictionTracker.RecordEvicted(session.SessionId);
            session.Dispose(_bindings, _fieldMap, _tableMap, _rowMap);
        }

        private void DisposeAllSessions()
        {
            List<EntitySession> all;
            lock (_sessionLock)
            {
                all = new List<EntitySession>(_sessionLru);
                _sessionLru.Clear();
                _sessionByKey.Clear();
            }
            for (int i = 0; i < all.Count; i++)
            {
                _evictionTracker.RecordEvicted(all[i].SessionId);
                all[i].Dispose(_bindings, _fieldMap, _tableMap, _rowMap);
            }
        }

        private bool IsEvictedFieldId(string fieldId)
        {
            return SessionEvictionTracker.TryParseFieldSessionId(fieldId, out long sid)
                && _evictionTracker.IsEvicted(sid);
        }

        private bool IsEvictedTableOrRowId(string id)
        {
            return SessionEvictionTracker.TryParseAnySessionId(id, out long sid)
                && _evictionTracker.IsEvicted(sid);
        }

        private void ResetSaveState()
        {
            Interlocked.Increment(ref _saveGeneration);
            DisposeAllSessions();
            var prevPinned = _pinned;
            _pinned = new BindingScope();
            try { prevPinned?.Dispose(_bindings); } catch { }
            _entityCache.Clear();
            while (_entityCacheOrder.TryDequeue(out _)) { }
            _clubTeamsCache.Clear();
            _clubTeamsCacheSaveGuid = 0;
            _nationsCacheJson = null;
            _nationsCacheSaveGuid = 0;
            _fieldMap.Clear();
            _tableMap.Clear();
            _rowMap.Clear();
            _cachedClubUid = 0;
            _cachedManagerUid = 0;
            _cachedCaptainUid = 0;
            _cachedMgrRef = null;
            _cachedTeamRef = null;
            _cachedClubRef = null;
            _cachedSearchRef = null;
            _ramEngine?.InvalidateExtendedCaches();
            ClearCachedGameDateIso();
            ResetAutoSimOnSaveChange();
            // NEVER reset _fieldCounter, _tableCounter, _rowCounter or _entitySessionCounter so stale IDs never collide!
        }

        private void CaptureSaveGuid(InteropReference iref)
        {
            if (iref == null) return;
            try
            {
                if (iref.TryGetValue(1198877028u, out int g) && g != 0)
                {
                    if (_saveGuid != 0 && _saveGuid != g)
                    {
                        Plugin.WriteLog($"Save GUID changed ({_saveGuid} -> {g}); disposing all active sessions and clearing caches.");
                        ResetSaveState();
                    }
                    _saveGuid = g;
                }
            }
            catch { }
        }

        private void CacheEntity(string key, InteropReference iref)
        {
            if (string.IsNullOrEmpty(key) || iref == null) return;
            bool added = _entityCache.TryAdd(key, iref);
            if (!added)
            {
                _entityCache[key] = iref;
                return;
            }

            _entityCacheOrder.Enqueue(key);
            while (_entityCache.Count > MaxEntityCacheSize && _entityCacheOrder.TryDequeue(out var oldest))
            {
                if (oldest == "club" || oldest == "manager" || oldest == "captain") continue;
                _entityCache.TryRemove(oldest, out _);
            }
        }

        private static string SafePersistentId(InteropReference iref)
        {
            if (iref == null) return "";
            try { return iref.GetPersistentIdentity() ?? ""; }
            catch { return ""; }
        }

        internal static bool TryExtractDbIndex(InteropReference r, out int tableType, out int dbIdx)
        {
            tableType = 0;
            dbIdx = -1;
            if (r == null) return false;
            try
            {
                if (r.TryGetValue(1685218662u, out int dref))
                {
                    if (dref != 0)
                    {
                        tableType = (int)(((uint)dref >> 24) & 0xFFu);
                        dbIdx = dref & 0x00FFFFFF;
                        bool validTt = tableType > 0 || r.TryCast<AwardReference>() != null;
                        return validTt && dbIdx >= 0 && dbIdx <= RefKeyHelper.MaxDbIndex;
                    }
                    if (r.TryCast<AwardReference>() != null)
                    {
                        tableType = (int)DatabaseTableType.Award;
                        dbIdx = 0;
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static int ExtractCategoryDbIndex(InteropReference iref, EntityCategory cat)
        {
            if (!TryExtractDbIndex(iref, out int tableType, out int dbIdx)) return -1;
            switch (cat)
            {
                case EntityCategory.Person: return tableType == (int)DatabaseTableType.Person ? dbIdx : -1;
                case EntityCategory.Club: return tableType == (int)DatabaseTableType.Club ? dbIdx : -1;
                case EntityCategory.Competition: return tableType == (int)DatabaseTableType.Comp ? dbIdx : -1;
                case EntityCategory.Nation: return tableType == (int)DatabaseTableType.Nation ? dbIdx : -1;
                case EntityCategory.NationalTeam: return tableType == (int)DatabaseTableType.NationalTeamContainer ? dbIdx : -1;
                default: return -1;
            }
        }

        private static bool IsTeamReference(InteropReference iref)
        {
            if (iref == null) return false;
            try
            {
                string typeName = iref.GetIl2CppType()?.Name ?? "";
                if (typeName.Equals("TeamReference", StringComparison.OrdinalIgnoreCase)) return true;
                if (iref.TryCast<TeamReference>() != null) return true;
            }
            catch { }
            return false;
        }

        private static EntityCategory DetectEntityCategory(InteropReference iref)
        {
            if (iref == null) return EntityCategory.Other;
            string typeName = "";
            try { typeName = iref.GetIl2CppType()?.Name ?? ""; } catch { }

            // Classify NationalTeamContainerReference BEFORE checking "Nation"!
            if (typeName.Equals("NationalTeamContainerReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.NationalTeam;
            if (typeName.Equals("ClubReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Club;
            if (typeName.Equals("CompReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Competition;
            if (typeName.Equals("NationReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Nation;
            if (typeName.Equals("PersonReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Person;

            if (typeName.IndexOf("NationalTeamContainer", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("NationalTeam", StringComparison.OrdinalIgnoreCase) >= 0)
                return EntityCategory.NationalTeam;
            if (typeName.IndexOf("Comp", StringComparison.OrdinalIgnoreCase) >= 0) return EntityCategory.Competition;
            if (typeName.IndexOf("Nation", StringComparison.OrdinalIgnoreCase) >= 0) return EntityCategory.Nation;
            if (typeName.IndexOf("Club", StringComparison.OrdinalIgnoreCase) >= 0) return EntityCategory.Club;
            if (typeName.IndexOf("Person", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("Player", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("Manager", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("Staff", StringComparison.OrdinalIgnoreCase) >= 0)
                return EntityCategory.Person;

            if (TryExtractDbIndex(iref, out int tableType, out _))
            {
                if (tableType == (int)DatabaseTableType.Person) return EntityCategory.Person;
                if (tableType == (int)DatabaseTableType.Club) return EntityCategory.Club;
                if (tableType == (int)DatabaseTableType.NationalTeamContainer) return EntityCategory.NationalTeam;
                if (tableType == (int)DatabaseTableType.Nation) return EntityCategory.Nation;
                if (tableType == (int)DatabaseTableType.Comp) return EntityCategory.Competition;
            }

            return EntityCategory.Other;
        }

        private static EntityCategory ParseScanCategory(string kind)
        {
            switch ((kind ?? "person").Trim().ToLowerInvariant())
            {
                case "club":
                case "clubs":
                    return EntityCategory.Club;
                case "competition":
                case "competitions":
                case "comp":
                case "league":
                case "leagues":
                    return EntityCategory.Competition;
                case "national_team":
                case "nationalteam":
                case "national_teams":
                case "ntc":
                    return EntityCategory.NationalTeam;
                case "nation":
                case "nations":
                case "country":
                case "countries":
                    return EntityCategory.Nation;
                default:
                    return EntityCategory.Person;
            }
        }

        private static bool IsPlayerAbilities(long pca, long ppa) => pca > 0 || ppa != 0;

        private static string NormalizeBoolStr(string s)
        {
            if (string.IsNullOrEmpty(s)) return "false";
            string t = s.Trim();
            return (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1") ? "true" : "false";
        }

        private static bool TvToBool(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return false;
            try
            {
                if (tv.DataType != null && tv.DataType.Name == "Boolean" && tv.TryGet<bool>(out bool bv))
                    return bv;
            }
            catch { }
            return NormalizeBoolStr(TvToStr(tv)) == "true";
        }

        private static bool TryTranslateSiCoreDateTime(SI.Core.DateTime siDt, out string cleanDate)
        {
            cleanDate = null;
            if (siDt == null || !siDt.IsValid) return false;
            try
            {
                if (!SI.Translation.TranslationManager.IsAvailable) return false;
                var tokens = new[] { GameDateFormatHelper.PreferredDateFormatToken, GameDateFormatHelper.FallbackDateFormatToken };
                for (int i = 0; i < tokens.Length; i++)
                {
                    var tr = SI.Translation.TranslationManager.Format(tokens[i]);
                    if (tr == null) continue;
                    if (tr.m_variables == null)
                        tr.m_variables = new Il2CppSystem.Collections.Generic.List<SI.Translation.Translation.VariableData>();
                    tr.m_variables.Add(new SI.Translation.Translation.VariableData(
                        (SI.Translation.Translation.TranslationIndex)1u,
                        siDt.Data1,
                        0L,
                        siDt.Type,
                        SI.Translation.EmbeddedDataFlags.DontAddEmbeddedData));
                    string rendered = tr;
                    if (GameDateFormatHelper.TryNormalizeDateString(rendered, out string clean))
                    {
                        cleanDate = clean;
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static bool TryReadGameDate(TypedValue tv, out string isoDate)
        {
            isoDate = null;
            if (tv == null || tv.IsNull) return false;

            string dtName = "";
            try { dtName = tv.DataType != null ? (tv.DataType.Name ?? "") : ""; }
            catch { return false; }

            if (dtName == "GameDate")
            {
                try
                {
                    if (tv.TryGet<FM.GamePlugin.GameDate>(out var gd))
                    {
                        var dt = FM.GamePlugin.GameDate.ToDateTime(gd);
                        if (dt.Year >= 1 && dt.Year <= 9999 && dt.Month >= 1 && dt.Month <= 12 && dt.Day >= 1 && dt.Day <= 31)
                        {
                            isoDate = DateWriteHelper.FormatIsoDate(dt.Year, dt.Month, dt.Day);
                            return true;
                        }
                    }
                }
                catch { }
                return false;
            }

            if (dtName == "DateTime")
            {
                // [HIGH-4] Isolate TryGet<Il2CppSystem.DateTime> in its own try/catch so cast failures never skip SI.Core.DateTime!
                try
                {
                    if (tv.TryGet<Il2CppSystem.DateTime>(out var idt))
                    {
                        if (idt.Year >= DateWriteHelper.MinYear && idt.Year <= DateWriteHelper.MaxYear
                            && idt.Month >= 1 && idt.Month <= 12
                            && idt.Day >= 1 && idt.Day <= 31)
                        {
                            isoDate = DateWriteHelper.FormatIsoDate(idt.Year, idt.Month, idt.Day);
                            return true;
                        }
                    }
                }
                catch { }

                try
                {
                    var siDt = tv.Get()?.TryCast<SI.Core.DateTime>();
                    if (siDt != null && siDt.IsValid)
                    {
                        if (TryTranslateSiCoreDateTime(siDt, out string trDate)
                            && GameDateFormatHelper.TryParseToIsoDate(trDate, out isoDate))
                        {
                            return true;
                        }

                        string raw = siDt.ToString();
                        if (!GameDateFormatHelper.IsRawRecordDump(raw)
                            && GameDateFormatHelper.TryParseToIsoDate(raw, out isoDate))
                        {
                            return true;
                        }
                    }
                }
                catch { }
            }

            return false;
        }

        private static bool TryReadColor32(TypedValue tv, out string hexColor)
        {
            hexColor = null;
            if (tv == null || tv.IsNull) return false;
            try
            {
                if (tv.DataType != null && tv.DataType.Name == "Color32" && tv.TryGet<UnityEngine.Color32>(out var c))
                {
                    hexColor = ColorWriteHelper.FormatHexColor(c.r, c.g, c.b);
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static string FormatDateOrStr(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            if (TryReadGameDate(tv, out string iso)) return iso;
            try
            {
                var siDt = tv.Get()?.TryCast<SI.Core.DateTime>();
                if (siDt != null && siDt.IsValid && TryTranslateSiCoreDateTime(siDt, out string translated))
                    return translated;
            }
            catch { }
            string raw = TvToStr(tv);
            if (GameDateFormatHelper.IsRawRecordDump(raw)) return "";
            return raw;
        }

        private static string FormatFieldValue(string kind, TypedValue tv, string fallback)
        {
            if (tv == null || tv.IsNull)
            {
                return kind == "boolean" ? NormalizeBoolStr(fallback) : (fallback ?? "");
            }
            if (kind == "date" && TryReadGameDate(tv, out string iso))
                return iso;
            if (kind == "color" && TryReadColor32(tv, out string hex))
                return hex;
            string raw = TvToStr(tv);
            if (kind == "boolean" || (tv.DataType != null && tv.DataType.Name == "Boolean"))
                return NormalizeBoolStr(raw);
            return raw;
        }

        private static bool IsLeakedRawTypeName(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            string t = s.Trim();
            if (t.StartsWith("System.Collections.Generic.List", StringComparison.Ordinal)
                || t.StartsWith("System.Collections.", StringComparison.Ordinal)
                || t.StartsWith("Il2CppSystem.Collections.", StringComparison.Ordinal)
                || t.StartsWith("SI.Core.", StringComparison.Ordinal)
                || t.StartsWith("SI.Bindable.", StringComparison.Ordinal)
                || t.StartsWith("SI.Interop.", StringComparison.Ordinal)
                || t.StartsWith("FM.UI.", StringComparison.Ordinal))
                return true;
            return DynamicValueHelper.IsRawTypeNameDump(t);
        }

        // Locale-invariant TypedValue -> string (C-3: reads DynamicNumber natively before AsString)
        private static string TvToStr(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.SignedWhole:
                            return dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate).ToString(CultureInfo.InvariantCulture);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate).ToString(CultureInfo.InvariantCulture);
                        case DynamicNumber.NumberKind.FloatingPoint:
                            double dv = dn.GetDouble();
                            if (double.IsNaN(dv) || double.IsInfinity(dv)) return "0";
                            return dv.ToString("R", CultureInfo.InvariantCulture);
                        default:
                            return "";
                    }
                }
            }
            catch { }

            try
            {
                if (TryReadGameDate(tv, out string iso)) return iso;
                if (TryReadColor32(tv, out string hex)) return hex;
            }
            catch { }

            try
            {
                if (tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>() != null)
                    return "";
            }
            catch { }

            try
            {
                string s = DynamicValueHelper.SanitizeText(tv.AsString());
                return IsLeakedRawTypeName(s) ? "" : s;
            }
            catch { return ""; }
        }

        private static long? TvToLong(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.SignedWhole:
                            return dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            ulong ul = dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate);
                            return ul <= (ulong)long.MaxValue ? (long)ul : long.MaxValue;
                        case DynamicNumber.NumberKind.FloatingPoint:
                            double dv = dn.GetDouble();
                            if (!double.IsNaN(dv) && !double.IsInfinity(dv)
                                && dv >= -9223372036854775808.0 && dv < 9223372036854775808.0)
                                return (long)Math.Round(dv);
                            return null;
                        default:
                            return null;
                    }
                }
            }
            catch { }

            try
            {
                string s = tv.AsString();
                if (string.IsNullOrWhiteSpace(s)) return null;
                s = MiniJson.CleanRichText(s);
                if (long.TryParse(s, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long v)) return v;
                if (double.TryParse(s, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dv)
                    && !double.IsNaN(dv) && !double.IsInfinity(dv)
                    && dv >= -9223372036854775808.0 && dv < 9223372036854775808.0)
                    return (long)Math.Round(dv);
            }
            catch { }
            return null;
        }

        private long? TvToLongOrDyn(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = TvToLong(tv);
            if (direct.HasValue) return direct;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    if (pvId != 0 && dynRef.TryGetValue(pvId, out var innerPv) && innerPv != null && !innerPv.IsNull)
                        return TvToLong(innerPv);
                }
            }
            catch { }
            return null;
        }

        private string TvToStrOrDyn(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var rawObj = tv.Get();
                if (rawObj != null)
                {
                    if (rawObj.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>() != null)
                        return "";

                    var dynRef = rawObj.TryCast<DynamicReference>();
                    if (dynRef != null)
                    {
                        var keysToTry = new[] { "DisplayValue", "PropertyValue", "TransferValueRangeString", "TransferValueRangeSimpleTitle", "InjuryDescription" };
                        for (int i = 0; i < keysToTry.Length; i++)
                        {
                            uint pid = GetCachedPropertyId(keysToTry[i]);
                            if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                            {
                                string s = DynamicValueHelper.SanitizeText(TvToStr(inner));
                                if (!string.IsNullOrEmpty(s) && !IsLeakedRawTypeName(s)) return s;
                            }
                        }
                        // Never fall through to tv.AsString() on DynamicReference (would leak "SI.Bindable.DynamicReference")
                        return "";
                    }
                }
            }
            catch { }
            string res = DynamicValueHelper.SanitizeText(TvToStr(tv));
            return IsLeakedRawTypeName(res) ? "" : res;
        }

        private string TvToTransferValueRange(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keysToTry = new[]
                    {
                        "TransferValueRangeString",
                        "TransferValueRangeSimpleTitle",
                        "DisplayValue",
                        "PropertyValue",
                        "TransferValueRangeMaxValue"
                    };
                    for (int i = 0; i < keysToTry.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keysToTry[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            string s = DynamicValueHelper.SanitizeText(TvToStr(inner));
                            if (!string.IsNullOrEmpty(s)) return s;
                        }
                    }
                    return "";
                }
            }
            catch { }
            return DynamicValueHelper.SanitizeText(TvToStr(tv));
        }

        private long TvToMoneyLong(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return 0;
            var direct = TvToLong(tv);
            if (direct.HasValue) return direct.Value > 0 ? direct.Value : 0;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keys = new[] { "SortValue", "PropertyValue", "Value", "DisplayValue" };
                    for (int i = 0; i < keys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var lv = TvToLong(inner);
                            if (lv.HasValue) return lv.Value > 0 ? lv.Value : 0;
                            long parsed = ClubAuditHelper.ParseMoneyValue(TvToStr(inner));
                            if (parsed > 0) return parsed;
                        }
                    }
                    return 0;
                }
            }
            catch { }
            return ClubAuditHelper.ParseMoneyValue(TvToStr(tv));
        }

        private long TvToTransferValueMax(TypedValue tv, string fallbackRangeText)
        {
            if (tv != null && !tv.IsNull)
            {
                try
                {
                    var dynRef = tv.Get()?.TryCast<DynamicReference>();
                    if (dynRef != null)
                    {
                        uint maxId = GetCachedPropertyId("TransferValueRangeMaxValue");
                        if (maxId != 0 && dynRef.TryGetValue(maxId, out var maxTv) && maxTv != null && !maxTv.IsNull)
                        {
                            long parsedMax = TvToMoneyLong(maxTv);
                            if (parsedMax > 0) return parsedMax;
                        }
                    }
                }
                catch { }
            }
            return ClubAuditHelper.ParseTransferValueMax(fallbackRangeText);
        }

        private string ExtractSyncInjuryText(TypedValue injTv, out InteropReference asyncInjuryRef)
        {
            asyncInjuryRef = null;
            if (injTv == null || injTv.IsNull) return "";
            try
            {
                var injDyn = injTv.Get()?.TryCast<DynamicReference>();
                if (injDyn != null)
                {
                    uint injDescId = GetCachedPropertyId("InjuryDescription");
                    string text = "";
                    if (injDescId != 0 && injDyn.TryGetValue(injDescId, out var descTv) && descTv != null && !descTv.IsNull)
                        text = TvToStrOrDyn(descTv);
                    if (string.IsNullOrEmpty(text))
                        text = TvToStrOrDyn(injTv);
                    return text;
                }
                asyncInjuryRef = injTv.Get()?.TryCast<InteropReference>();
            }
            catch { }
            return "";
        }

        /// <summary>
        /// Reads genuinely ACTIVE suspension matches from FM27's BansOverview / BanOverviewDefault DynamicReference(s).
        /// Unlike SuspensionsCount (which tracks historical season suspensions already served), BanIsActive (QFaR)
        /// matches FM27's own PlayerRemoveAllBans / TeamRemoveAllBans eligibility 1-to-1.
        /// </summary>
        private long ExtractActiveSuspensionCount(Dictionary<string, TypedValue> vals)
        {
            if (vals == null) return 0;

            uint isActiveId = GetCachedPropertyId("BanIsActive");
            if (isActiveId == 0) isActiveId = 0x51466152u; // QFaR
            uint durationId = GetCachedPropertyId("BanDuration");
            if (durationId == 0) durationId = 0x6E454C68u; // nELh
            uint durationStrId = GetCachedPropertyId("BanDurationString");
            if (durationStrId == 0) durationStrId = 0x42647553u; // BduS
            uint remMatchesId = GetCachedPropertyId("ActiveBanMatchesRemaining");
            if (remMatchesId == 0) remMatchesId = 0x704D6A77u; // pMjw
            uint scopeStrId = GetCachedPropertyId("BanScopeString");
            if (scopeStrId == 0) scopeStrId = 0x4F6D4376u; // OmCv
            uint scopeId = GetCachedPropertyId("BanScope");
            if (scopeId == 0) scopeId = 0x704D6A7Cu; // pMj|

            var entries = new List<ActiveBanHelper.ActiveBanEntry>(4);

            Action<DynamicReference> collectDyn = dyn =>
            {
                if (dyn == null) return;
                try
                {
                    bool isActive = false;
                    if (dyn.TryGetValue(isActiveId, out var activeTv) && activeTv != null && !activeTv.IsNull)
                        isActive = TvToBool(activeTv);
                    if (!isActive) return;

                    long duration = 0;
                    if (dyn.TryGetValue(durationId, out var durTv) && durTv != null && !durTv.IsNull)
                        duration = TvToLongOrDyn(durTv) ?? 0;

                    long explicitRem = 0;
                    if (dyn.TryGetValue(remMatchesId, out var remTv) && remTv != null && !remTv.IsNull)
                        explicitRem = TvToLongOrDyn(remTv) ?? 0;

                    string durText = "";
                    if (dyn.TryGetValue(durationStrId, out var durStrTv) && durStrTv != null && !durStrTv.IsNull)
                        durText = TvToStrOrDyn(durStrTv) ?? "";

                    string scopeKey = "";
                    if (dyn.TryGetValue(scopeStrId, out var scopeStrTv) && scopeStrTv != null && !scopeStrTv.IsNull)
                        scopeKey = TvToStrOrDyn(scopeStrTv) ?? "";
                    if (string.IsNullOrWhiteSpace(scopeKey) && dyn.TryGetValue(scopeId, out var scopeNumTv) && scopeNumTv != null && !scopeNumTv.IsNull)
                        scopeKey = TvToStrOrDyn(scopeNumTv) ?? "";

                    entries.Add(new ActiveBanHelper.ActiveBanEntry
                    {
                        IsActive = true,
                        Duration = duration,
                        ExplicitRemaining = explicitRem,
                        DurationText = durText,
                        ScopeKey = scopeKey
                    });
                }
                catch { }
            };

            try
            {
                var listTv = vals.GetValueOrDefault("BansOverview");
                var list = listTv != null && !listTv.IsNull
                    ? listTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>()
                    : null;
                if (list != null && list.Count > 0)
                {
                    int cap = Math.Min(list.Count, 16);
                    for (int i = 0; i < cap; i++)
                    {
                        try
                        {
                            var dyn = list[i]?.Get()?.TryCast<DynamicReference>();
                            if (dyn != null) collectDyn(dyn);
                        }
                        catch { }
                    }
                    return ActiveBanHelper.ComputeActiveBanMatches(entries);
                }
            }
            catch { }

            try
            {
                var defTv = vals.GetValueOrDefault("BanOverviewDefault");
                var defDyn = defTv != null && !defTv.IsNull
                    ? defTv.Get()?.TryCast<DynamicReference>()
                    : null;
                if (defDyn != null)
                {
                    collectDyn(defDyn);
                    return ActiveBanHelper.ComputeActiveBanMatches(entries);
                }
            }
            catch { }

            return 0;
        }

        private long? TvToAttrInt(TypedValue tv)
        {
            return DynamicValueHelper.SanitizeAttrNullable(TvToAttrIntRaw(tv));
        }

        private long? TvToAttrIntRaw(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    if (pvId != 0 && dynRef.TryGetValue(pvId, out var pvTv) && pvTv != null && !pvTv.IsNull)
                    {
                        var directPv = TvToLong(pvTv);
                        if (directPv.HasValue) return directPv.Value;
                        var parsedPv = DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(pvTv));
                        if (parsedPv.HasValue) return parsedPv.Value;
                    }

                    long? minVal = null;
                    long? maxVal = null;
                    uint minId = GetCachedPropertyId("AttributeMinValue");
                    if (minId != 0 && dynRef.TryGetValue(minId, out var minTv) && minTv != null && !minTv.IsNull)
                        minVal = TvToLong(minTv) ?? DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(minTv));

                    uint maxId = GetCachedPropertyId("AttributeMaxValue");
                    if (maxId != 0 && dynRef.TryGetValue(maxId, out var maxTv) && maxTv != null && !maxTv.IsNull)
                        maxVal = TvToLong(maxTv) ?? DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(maxTv));

                    var combined = DynamicValueHelper.CombineAttrBounds(minVal, maxVal);
                    if (combined.HasValue) return combined.Value;

                    uint dvId = GetCachedPropertyId("DisplayValue");
                    if (dvId != 0 && dynRef.TryGetValue(dvId, out var dvTv) && dvTv != null && !dvTv.IsNull)
                    {
                        var parsedDv = DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(dvTv));
                        if (parsedDv.HasValue) return parsedDv.Value;
                    }

                    return null;
                }
            }
            catch { }

            var direct = TvToLong(tv);
            if (direct.HasValue) return direct.Value;
            return DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(tv));
        }

        private static int TvToDbTableType(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return KitTableExclusionHelper.DbTableTypeCount;
            var num = TvToLong(tv);
            if (num.HasValue && num.Value >= 0 && num.Value <= 255) return (int)num.Value;
            try
            {
                if (tv.TryGet<DatabaseTableType>(out var dbt))
                    return (int)dbt;
            }
            catch { }
            string s = TvToStr(tv);
            if (!string.IsNullOrEmpty(s))
            {
                if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv) && iv >= 0 && iv <= 255)
                    return iv;
                if (Enum.TryParse<DatabaseTableType>(s, true, out var parsed))
                    return (int)parsed;
            }
            return KitTableExclusionHelper.DbTableTypeCount;
        }

        private static int? TvToEditorMode(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var num = TvToLong(tv);
            if (num.HasValue && num.Value >= 0 && num.Value <= 255) return (int)num.Value;
            try
            {
                if (tv.TryGet<EditorMode>(out var em))
                    return (int)em;
            }
            catch { }
            string s = TvToStr(tv);
            if (!string.IsNullOrEmpty(s))
            {
                if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv))
                    return iv;
                if (Enum.TryParse<EditorMode>(s, true, out var parsed))
                    return (int)parsed;
            }
            return null;
        }

        private static double? TvToDouble(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.SignedWhole:
                            return dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.FloatingPoint:
                            double dv = dn.GetDouble();
                            return (!double.IsNaN(dv) && !double.IsInfinity(dv)) ? dv : (double?)null;
                        default:
                            return null;
                    }
                }
            }
            catch { }

            string s = TvToStr(tv);
            return ParseFlexibleDouble(s);
        }

        internal static double? ParseFlexibleDouble(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string s = MiniJson.CleanRichText(raw).Trim();
            if (s.Length == 0 || s == "-" || s == "--" || s.Equals("N/A", StringComparison.OrdinalIgnoreCase))
                return null;
            if (s.EndsWith("%", StringComparison.Ordinal))
                s = s.Substring(0, s.Length - 1).Trim();
            if (s.EndsWith("km", StringComparison.OrdinalIgnoreCase))
                s = s.Substring(0, s.Length - 2).Trim();
            // Remove thousand-separator commas (e.g. "1,240" or "1,240.5") when comma is followed by 3 digits
            if (s.IndexOf(',') >= 0)
            {
                if (s.IndexOf('.') >= 0)
                    s = s.Replace(",", "");
                else
                {
                    int commaIdx = s.LastIndexOf(',');
                    int afterLen = s.Length - commaIdx - 1;
                    if (afterLen == 3) s = s.Replace(",", "");
                    else if (afterLen == 1 || afterLen == 2) s = s.Replace(',', '.');
                    else s = s.Replace(",", "");
                }
            }
            if (double.TryParse(s, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double d)
                && !double.IsNaN(d) && !double.IsInfinity(d))
            {
                return d;
            }
            return null;
        }

        private long? TvToStatLong(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = TvToLong(tv);
            if (direct.HasValue) return direct.Value;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keys = new[] { "Count", "SortValue", "PropertyValue", "DisplayValue" };
                    for (int i = 0; i < keys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var lv = TvToLong(inner);
                            if (lv.HasValue) return lv.Value;
                            var dv = ParseFlexibleDouble(TvToStr(inner));
                            if (dv.HasValue) return (long)Math.Round(dv.Value);
                        }
                    }
                    return null;
                }
            }
            catch { }
            var fallbackD = ParseFlexibleDouble(TvToStr(tv));
            return fallbackD.HasValue ? (long)Math.Round(fallbackD.Value) : (long?)null;
        }

        private double? TvToStatDouble(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = TvToDouble(tv);
            if (direct.HasValue) return direct.Value;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keys = new[] { "PropertyValue", "SortValue", "DisplayValue", "Count" };
                    for (int i = 0; i < keys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var dv = TvToDouble(inner);
                            if (dv.HasValue) return dv.Value;
                        }
                    }
                    return null;
                }
            }
            catch { }
            return ParseFlexibleDouble(TvToStr(tv));
        }

        private TypedValue ReadDynamicProp(DynamicReference dynRef, string propName, uint fallbackPropId = 0)
        {
            if (dynRef == null) return null;
            try
            {
                uint pid = GetCachedPropertyId(propName);
                if (pid != 0 && dynRef.TryGetValue(pid, out var val) && val != null && !val.IsNull)
                    return val;
                if (fallbackPropId != 0 && fallbackPropId != pid
                    && dynRef.TryGetValue(fallbackPropId, out var fbVal) && fbVal != null && !fbVal.IsNull)
                    return fbVal;
            }
            catch { }
            return null;
        }

        private void ReadDynamicOrInteropProps(
            TypedValue containerTv,
            List<string> propNames,
            int waitMs,
            Action<Dictionary<string, TypedValue>> onDone)
        {
            if (containerTv == null || containerTv.IsNull || propNames == null || propNames.Count == 0)
            {
                onDone(new Dictionary<string, TypedValue>());
                return;
            }

            DynamicReference dynRef = null;
            try { dynRef = containerTv.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dynRef != null)
            {
                var dict = new Dictionary<string, TypedValue>(propNames.Count);
                for (int i = 0; i < propNames.Count; i++)
                {
                    string p = propNames[i];
                    var v = ReadDynamicProp(dynRef, p);
                    if (v != null && !v.IsNull) dict[p] = v;
                }
                onDone(dict);
                return;
            }

            Il2CppSystem.Object obj = null;
            try { obj = containerTv.Get(); } catch { }
            if (obj == null)
            {
                onDone(new Dictionary<string, TypedValue>());
                return;
            }

            BindObjProps(obj, propNames, waitMs, false, (vals, _) => onDone(vals));
        }

        private static bool IsSettledValue(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return false;
            try
            {
                if (tv.TryCast<NumericTypedValue>() != null) return true;
            }
            catch { }

            string dtName = "";
            try { dtName = tv.DataType != null ? (tv.DataType.Name ?? "") : ""; } catch { }
            if (dtName == "Boolean" || dtName == "GameDate" || dtName == "Color32" || dtName == "DateTime") return true;
            if (dtName == "String")
            {
                try { return !string.IsNullOrEmpty(tv.AsString()); }
                catch { return false; }
            }

            try
            {
                var list = tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                if (list != null) return list.Count > 0;
            }
            catch { }

            return true;
        }

        private bool IsLikelyLeafPlaceholder(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return true;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    if (dn.Kind == DynamicNumber.NumberKind.FloatingPoint)
                        return LeafSettleHelper.IsPlaceholderDouble(dn.GetDouble());
                    var l = TvToLong(tv);
                    return !l.HasValue || LeafSettleHelper.IsPlaceholderNumber(l.Value);
                }
            }
            catch { }

            string dtName = "";
            try { dtName = tv.DataType != null ? (tv.DataType.Name ?? "") : ""; } catch { }

            if (dtName == "Boolean")
                return LeafSettleHelper.IsPlaceholderBool(TvToBool(tv));

            if (dtName == "String")
                return LeafSettleHelper.IsPlaceholderString(TvToStr(tv));

            if (dtName == "GameDate" || dtName == "DateTime")
            {
                if (TryReadGameDate(tv, out string iso))
                    return LeafSettleHelper.IsPlaceholderDateIso(iso);
                return true;
            }

            if (dtName == "Color32")
            {
                if (TryReadColor32(tv, out string hex))
                    return string.Equals(hex, "#000000", StringComparison.OrdinalIgnoreCase);
                return true;
            }

            if (dtName == "DynamicReference")
            {
                try
                {
                    var dynRef = tv.Get()?.TryCast<DynamicReference>();
                    if (dynRef == null) return true;
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    uint dvId = GetCachedPropertyId("DisplayValue");
                    TypedValue pvTv = null;
                    TypedValue dvTv = null;
                    bool hasPv = pvId != 0 && dynRef.TryGetValue(pvId, out pvTv) && pvTv != null && !pvTv.IsNull;
                    bool hasDv = dvId != 0 && dynRef.TryGetValue(dvId, out dvTv) && dvTv != null && !dvTv.IsNull;
                    if (!hasPv && !hasDv) return true;
                    if (hasPv && !IsLikelyLeafPlaceholder(pvTv)) return false;
                    if (hasDv && !IsLikelyLeafPlaceholder(dvTv)) return false;
                    return true;
                }
                catch { return true; }
            }

            return false;
        }

        private void BindPathAsync(
            string fullPath,
            int waitMs,
            bool pin,
            Action<Bindings.Key, TypedValue> onDone,
            BindingScope scope = null,
            int settleDebounceMs = SettleDebounceMs)
        {
            if (string.IsNullOrEmpty(fullPath) || !EnsureSubsystems(out _))
            {
                onDone(default, null);
                return;
            }

            BindingScope targetScope = pin ? (scope ?? _pinned) : null;
            if (pin && targetScope.IsDisposed)
            {
                onDone(default, null);
                return;
            }

            TypedValue latest = null;
            int finished = 0;
            bool bound = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Bindings.Key key = default;
            Bindings.ValueChangedCallback cb = null;
            Action<Bindings.Key, TypedValue> doneCb = onDone;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                if (bound && !IsSettledValue(latest))
                {
                    try
                    {
                        var polled = _bindings.Get(ref key);
                        if (polled != null && !polled.IsNull && (latest == null || latest.IsNull || IsSettledValue(polled)))
                            latest = polled;
                    }
                    catch { }
                }
                if (bound && !pin)
                {
                    try { var k2 = key; _bindings.Unbind(ref k2, cb); } catch { }
                }
                var cbToInvoke = Interlocked.Exchange(ref doneCb, null);
                var resultVal = latest;
                latest = null;
                if (!pin) cb = null;
                cbToInvoke?.Invoke(key, resultVal);
            };

            Action<int> scheduleSettle = debounceMs =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                int debounce = Math.Min(Math.Max(0, debounceMs), Math.Max(0, waitMs));
                var next = RunDelayed(debounce, finish);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref finished) != 0) next.Cancelled = true;
            };

            cb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                if (v != null && !v.IsNull)
                {
                    latest = v;
                    scheduleSettle(IsSettledValue(v) ? settleDebounceMs : Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                }
                else
                {
                    scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                }
            });

            try
            {
                var span = Il2CppSystem.MemoryExtensions.AsSpan(fullPath);
                key = _bindings.Bind(ref span, _ownerToken, cb);
                bound = true;
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindPathAsync.Bind('{fullPath}') error: {ex.Message}");
                finish();
                return;
            }

            if (pin && !targetScope.AddHandle(key, cb))
            {
                try { var k2 = key; _bindings.Unbind(ref k2, cb); } catch { }
                bound = false;
                finish();
                return;
            }

            try
            {
                var imm = _bindings.Get(ref key);
                if (imm != null && !imm.IsNull)
                {
                    latest = imm;
                    if (IsSettledValue(imm))
                        scheduleSettle(settleDebounceMs);
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindPathAsync.Get('{fullPath}') error: {ex.Message}");
            }

            maxTimer = RunDelayed(waitMs, finish);
            if (Volatile.Read(ref finished) != 0) maxTimer.Cancelled = true;
        }

        private void BindObjProps(
            Il2CppSystem.Object obj,
            List<string> props,
            int waitMs,
            bool pin,
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>> onDone,
            BindingScope scope = null,
            int settleDebounceMs = SettleDebounceMs,
            bool skipEmptyEarlySettle = false)
        {
            if (obj == null || props == null || props.Count == 0 || !EnsureSubsystems(out _))
            {
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            BindingScope targetScope = pin ? (scope ?? _pinned) : null;
            if (pin && targetScope.IsDisposed)
            {
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            var distinctProps = new List<string>(props.Count);
            var propSet = new HashSet<string>(StringComparer.Ordinal);
            foreach (var p in props)
            {
                if (!string.IsNullOrEmpty(p) && propSet.Add(p))
                    distinctProps.Add(p);
            }
            if (distinctProps.Count == 0)
            {
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            int expectedCount = distinctProps.Count;
            string rootName = $"fm27s_{Interlocked.Increment(ref _tempCounter)}";
            Bindings.Key rootKey;
            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(obj), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindObjProps.Set('{rootName}') error: {ex.Message}");
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            if (pin && !targetScope.AddRoot(rootKey))
            {
                try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(expectedCount);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            var keys = new Dictionary<string, Bindings.Key>(expectedCount);
            var cbs = new List<(Bindings.Key k, Bindings.ValueChangedCallback cb)>(expectedCount);

            int finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>> doneCb = onDone;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                Dictionary<string, TypedValue> snapshot;
                Dictionary<string, Bindings.Key> keySnapshot;
                lock (sync)
                {
                    foreach (var p in distinctProps)
                    {
                        if (!settled.Contains(p) && keys.TryGetValue(p, out var k))
                        {
                            try
                            {
                                var v = _bindings.Get(ref k);
                                if (v != null && !v.IsNull && (!vals.ContainsKey(p) || IsSettledValue(v)))
                                    vals[p] = v;
                            }
                            catch { }
                        }
                    }
                    snapshot = new Dictionary<string, TypedValue>(vals);
                    keySnapshot = new Dictionary<string, Bindings.Key>(keys);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                    keys.Clear();
                }

                if (!pin)
                {
                    for (int i = 0; i < cbs.Count; i++)
                    {
                        try { var k2 = cbs[i].k; _bindings.Unbind(ref k2, cbs[i].cb); } catch { }
                    }
                    try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
                }
                cbs.Clear();

                var cbToInvoke = Interlocked.Exchange(ref doneCb, null);
                cbToInvoke?.Invoke(snapshot, keySnapshot);
            };

            Action<int> scheduleSettle = debounceMs =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                int debounce = Math.Min(Math.Max(0, debounceMs), Math.Max(0, waitMs));
                var next = RunDelayed(debounce, finish);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref finished) != 0) next.Cancelled = true;
            };

            bool scopeAborted = false;
            foreach (var prop in distinctProps)
            {
                string p = prop;
                Bindings.ValueChangedCallback cb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                {
                    if (Volatile.Read(ref finished) != 0) return;
                    bool allStrict = false;
                    bool allDelivered = false;
                    lock (sync)
                    {
                        if (Volatile.Read(ref finished) != 0) return;
                        delivered.Add(p);
                        if (v != null && !v.IsNull)
                        {
                            vals[p] = v;
                            if (IsSettledValue(v)) settled.Add(p);
                            else settled.Remove(p);
                        }
                        if (setupDone)
                        {
                            allStrict = (settled.Count + failedCount >= expectedCount);
                            if (!allStrict)
                            {
                                int resolvedCount = settled.Count;
                                foreach (var dp in delivered)
                                {
                                    if (!settled.Contains(dp)) resolvedCount++;
                                }
                                allDelivered = (resolvedCount + failedCount >= expectedCount);
                            }
                        }
                    }
                    if (allStrict) scheduleSettle(settleDebounceMs);
                    else if (allDelivered && !skipEmptyEarlySettle) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                });

                Bindings.Key ck;
                try
                {
                    var rel = Il2CppSystem.MemoryExtensions.AsSpan(p);
                    ck = _bindings.Bind(ref rootKey, ref rel, _ownerToken, cb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjProps.Bind('{p}') error: {ex.Message}");
                    lock (sync) { failedCount++; }
                    continue;
                }

                if (pin && !targetScope.AddHandle(ck, cb))
                {
                    try { var k2 = ck; _bindings.Unbind(ref k2, cb); } catch { }
                    scopeAborted = true;
                    break;
                }

                lock (sync)
                {
                    keys[p] = ck;
                    cbs.Add((ck, cb));
                }

                try
                {
                    var imm = _bindings.Get(ref ck);
                    if (imm != null && !imm.IsNull)
                    {
                        lock (sync)
                        {
                            vals[p] = imm;
                            if (IsSettledValue(imm)) settled.Add(p);
                        }
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjProps.Get('{p}') error: {ex.Message}");
                }
            }

            if (scopeAborted)
            {
                finish();
                return;
            }

            bool readyStrict;
            bool readyDelivered = false;
            bool allFailed;
            lock (sync)
            {
                setupDone = true;
                allFailed = failedCount >= expectedCount;
                readyStrict = settled.Count + failedCount >= expectedCount;
                if (!readyStrict && !allFailed)
                {
                    int resolvedCount = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) resolvedCount++;
                    }
                    readyDelivered = (resolvedCount + failedCount >= expectedCount);
                }
            }

            if (allFailed)
            {
                finish();
                return;
            }

            if (readyStrict) scheduleSettle(settleDebounceMs);
            else if (readyDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));

            maxTimer = RunDelayed(waitMs, finish);
            if (Volatile.Read(ref finished) != 0) maxTimer.Cancelled = true;
        }

        // [CRITICAL-3] Mount sibling contexts ([human, team, club, ...]) on a container root so Bindings::FindContext succeeds!
        private void BindObjPropsWithContext(
            Il2CppSystem.Object obj,
            List<string> props,
            int maxMs,
            bool pin,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Action<Dictionary<string, TypedValue>, BindingScope> onDone,
            BindingScope existingScope = null)
        {
            BindObjPropsWithContextCore(
                obj,
                props,
                maxMs,
                pin,
                humanCtx,
                teamCtx,
                clubCtx,
                null,
                existingScope,
                SettleDebounceMs,
                (vals, _, scopeUsed) => onDone?.Invoke(vals, scopeUsed));
        }

        private void BindObjPropsWithContextCore(
            Il2CppSystem.Object obj,
            List<string> props,
            int maxMs,
            bool pin,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Dictionary<string, TypedValue> extraContexts,
            BindingScope existingScope,
            int settleDebounceMs,
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>, BindingScope> onDone)
        {
            if (!pin && _transientBindPool != null)
            {
                _transientBindPool.AcquireAndRun(releaseSlot =>
                    ExecuteBindObjPropsWithContextCore(
                        obj, props, maxMs, false, humanCtx, teamCtx, clubCtx,
                        extraContexts, existingScope, settleDebounceMs, onDone, releaseSlot));
                return;
            }
            ExecuteBindObjPropsWithContextCore(
                obj, props, maxMs, pin, humanCtx, teamCtx, clubCtx,
                extraContexts, existingScope, settleDebounceMs, onDone, null);
        }

        private void ExecuteBindObjPropsWithContextCore(
            Il2CppSystem.Object obj,
            List<string> props,
            int maxMs,
            bool pin,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Dictionary<string, TypedValue> extraContexts,
            BindingScope existingScope,
            int settleDebounceMs,
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>, BindingScope> onDone,
            Action releaseTransientSlot)
        {
            if (obj == null || props == null || props.Count == 0 || !EnsureSubsystems(out _))
            {
                releaseTransientSlot?.Invoke();
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), existingScope);
                return;
            }

            BindingScope targetScope = pin ? (existingScope ?? new BindingScope()) : null;
            if (pin && targetScope.IsDisposed)
            {
                releaseTransientSlot?.Invoke();
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                return;
            }

            var distinctProps = new List<string>(props.Count);
            var propSet = new HashSet<string>(StringComparer.Ordinal);
            foreach (var p in props)
            {
                if (!string.IsNullOrEmpty(p) && propSet.Add(p))
                    distinctProps.Add(p);
            }
            if (distinctProps.Count == 0)
            {
                releaseTransientSlot?.Invoke();
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                return;
            }

            int expectedCount = distinctProps.Count;
            string rootName = $"fm27s_ctx_{Interlocked.Increment(ref _tempCounter)}";
            var createdNodes = new List<Bindings.Key>(6);
            Bindings.Key rootKey;
            Bindings.Key targetKey;

            Action removeCreatedNodes = () =>
            {
                for (int i = createdNodes.Count - 1; i >= 0; i--)
                {
                    try { var nk = createdNodes[i]; _bindings.Remove(ref nk); } catch { }
                }
                createdNodes.Clear();
            };

            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Create(ref rootSpan, Bindings.NodeFlags.None);
                createdNodes.Add(rootKey);

                if (humanCtx != null)
                {
                    var hSpan = Il2CppSystem.MemoryExtensions.AsSpan("human");
                    createdNodes.Add(_bindings.Set(ref rootKey, ref hSpan, TypedValue.Create(humanCtx), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                }
                if (teamCtx != null)
                {
                    var tSpan = Il2CppSystem.MemoryExtensions.AsSpan("team");
                    createdNodes.Add(_bindings.Set(ref rootKey, ref tSpan, TypedValue.Create(teamCtx), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                }
                if (clubCtx != null)
                {
                    var cSpan = Il2CppSystem.MemoryExtensions.AsSpan("club");
                    createdNodes.Add(_bindings.Set(ref rootKey, ref cSpan, TypedValue.Create(clubCtx), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                }
                if (extraContexts != null)
                {
                    foreach (var kv in extraContexts)
                    {
                        if (string.IsNullOrEmpty(kv.Key) || kv.Value == null) continue;
                        var eSpan = Il2CppSystem.MemoryExtensions.AsSpan(kv.Key);
                        createdNodes.Add(_bindings.Set(ref rootKey, ref eSpan, kv.Value, Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }
                }

                var targetSpan = Il2CppSystem.MemoryExtensions.AsSpan("target");
                targetKey = _bindings.Set(ref rootKey, ref targetSpan, TypedValue.Create(obj), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                createdNodes.Add(targetKey);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindObjPropsWithContext.Setup('{rootName}') error: {ex.Message}");
                removeCreatedNodes();
                releaseTransientSlot?.Invoke();
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                return;
            }

            if (pin)
            {
                for (int i = 0; i < createdNodes.Count; i++)
                {
                    if (!targetScope.AddRoot(createdNodes[i]))
                    {
                        removeCreatedNodes();
                        releaseTransientSlot?.Invoke();
                        onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                        return;
                    }
                }
            }

            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(expectedCount);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            var keys = new Dictionary<string, Bindings.Key>(expectedCount);
            var cbs = new List<(Bindings.Key k, Bindings.ValueChangedCallback cb)>(expectedCount);

            int finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            var doneCb = onDone;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                Dictionary<string, TypedValue> snapshot;
                Dictionary<string, Bindings.Key> keySnapshot;
                lock (sync)
                {
                    foreach (var p in distinctProps)
                    {
                        if (!settled.Contains(p) && keys.TryGetValue(p, out var k))
                        {
                            try
                            {
                                var v = _bindings.Get(ref k);
                                if (v != null && !v.IsNull && (!vals.ContainsKey(p) || IsSettledValue(v)))
                                    vals[p] = v;
                            }
                            catch { }
                        }
                    }
                    snapshot = new Dictionary<string, TypedValue>(vals);
                    keySnapshot = new Dictionary<string, Bindings.Key>(keys);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                    keys.Clear();
                }

                if (!pin)
                {
                    for (int i = 0; i < cbs.Count; i++)
                    {
                        try { var k2 = cbs[i].k; _bindings.Unbind(ref k2, cbs[i].cb); } catch { }
                    }
                    removeCreatedNodes();
                }
                cbs.Clear();

                // Release global transient SI.Bindable slot BEFORE invoking callback so nested child binds can NEVER deadlock!
                releaseTransientSlot?.Invoke();

                var cbToInvoke = Interlocked.Exchange(ref doneCb, null);
                cbToInvoke?.Invoke(snapshot, keySnapshot, targetScope);
            };

            Action<int> scheduleSettle = debounceMs =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                int debounce = Math.Min(Math.Max(0, debounceMs), Math.Max(0, maxMs));
                var next = RunDelayed(debounce, finish);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref finished) != 0) next.Cancelled = true;
            };

            bool scopeAborted = false;
            foreach (var prop in distinctProps)
            {
                string p = prop;
                Bindings.ValueChangedCallback cb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                {
                    if (Volatile.Read(ref finished) != 0) return;
                    bool allStrict = false;
                    bool allDelivered = false;
                    lock (sync)
                    {
                        if (Volatile.Read(ref finished) != 0) return;
                        delivered.Add(p);
                        if (v != null && !v.IsNull)
                        {
                            vals[p] = v;
                            if (IsSettledValue(v)) settled.Add(p);
                            else settled.Remove(p);
                        }
                        if (setupDone)
                        {
                            allStrict = (settled.Count + failedCount >= expectedCount);
                            if (!allStrict)
                            {
                                int resolvedCount = settled.Count;
                                foreach (var dp in delivered)
                                {
                                    if (!settled.Contains(dp)) resolvedCount++;
                                }
                                allDelivered = (resolvedCount + failedCount >= expectedCount);
                            }
                        }
                    }
                    if (allStrict) scheduleSettle(settleDebounceMs);
                    else if (allDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                });

                Bindings.Key ck;
                try
                {
                    var rel = Il2CppSystem.MemoryExtensions.AsSpan(p);
                    ck = _bindings.Bind(ref targetKey, ref rel, _ownerToken, cb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjPropsWithContext.Bind('{p}') error: {ex.Message}");
                    lock (sync) { failedCount++; }
                    continue;
                }

                if (pin && !targetScope.AddHandle(ck, cb))
                {
                    try { var k2 = ck; _bindings.Unbind(ref k2, cb); } catch { }
                    scopeAborted = true;
                    break;
                }

                lock (sync)
                {
                    keys[p] = ck;
                    cbs.Add((ck, cb));
                }

                try
                {
                    var imm = _bindings.Get(ref ck);
                    if (imm != null && !imm.IsNull)
                    {
                        lock (sync)
                        {
                            vals[p] = imm;
                            if (IsSettledValue(imm)) settled.Add(p);
                        }
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjPropsWithContext.Get('{p}') error: {ex.Message}");
                }
            }

            if (scopeAborted)
            {
                finish();
                return;
            }

            bool readyStrict;
            bool readyDelivered = false;
            bool allFailed;
            lock (sync)
            {
                setupDone = true;
                allFailed = failedCount >= expectedCount;
                readyStrict = settled.Count + failedCount >= expectedCount;
                if (!readyStrict && !allFailed)
                {
                    int resolvedCount = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) resolvedCount++;
                    }
                    readyDelivered = (resolvedCount + failedCount >= expectedCount);
                }
            }

            if (allFailed)
            {
                finish();
                return;
            }

            if (readyStrict) scheduleSettle(settleDebounceMs);
            else if (readyDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));

            maxTimer = RunDelayed(maxMs, finish);
            if (Volatile.Read(ref finished) != 0) maxTimer.Cancelled = true;
        }

        private void EnsureContextRefsThen(Action onReady)
        {
            if (_cachedMgrRef != null && _cachedTeamRef != null && _cachedClubRef != null)
            {
                onReady();
                return;
            }

            var toFetch = new List<(string slot, string path)>(3);
            if (_cachedMgrRef == null) toFetch.Add(("mgr", "game.GameCurrentManager"));
            if (_cachedTeamRef == null) toFetch.Add(("team", "game.GameCurrentManager.Team"));
            if (_cachedClubRef == null) toFetch.Add(("club", "game.GameCurrentManager.ManagedClubTeam.Club"));

            int rem = toFetch.Count;
            if (rem == 0)
            {
                onReady();
                return;
            }

            for (int i = 0; i < toFetch.Count; i++)
            {
                var item = toFetch[i];
                BindPathAsync(item.path, 400, false, (_, tv) =>
                {
                    try
                    {
                        var iref = tv?.Get()?.TryCast<InteropReference>();
                        if (iref != null)
                        {
                            CaptureSaveGuid(iref);
                            if (item.slot == "mgr") { _cachedMgrRef = iref; CacheEntity("manager", iref); }
                            else if (item.slot == "team") { _cachedTeamRef = iref; }
                            else if (item.slot == "club") { _cachedClubRef = iref; CacheEntity("club", iref); }
                        }
                    }
                    catch { }
                    finally
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                            onReady();
                    }
                });
            }
        }

        private bool IsSameRefPointer(InteropReference a, InteropReference b)
        {
            if (a == null || b == null) return false;
            if (ReferenceEquals(a, b)) return true;
            try { return a.Pointer == b.Pointer && a.Pointer != IntPtr.Zero; } catch { return false; }
        }

        /// <summary>
        /// Resilient Team.Players resolver immune to temporary ctx=1 SI.Bindable stalls right after heavy IGE Editor loads.
        /// Proven live on FM27: when ctx=1 times out (1250ms -> null) immediately after EventFmxRefreshIgeProperties,
        /// direct BindPathAsync("game.GameCurrentManager.Team.Players") returns all 28 players in ~46ms and ctx=0 in ~91ms!
        /// </summary>
        private void ResolveTeamPlayersListThen(
            InteropReference teamRef,
            InteropReference clubRef,
            Action<Il2CppSystem.Collections.Generic.List<TypedValue>> onReady)
        {
            if (teamRef == null)
            {
                onReady?.Invoke(null);
                return;
            }

            bool isManagedFirstTeam = IsSameRefPointer(teamRef, _cachedTeamRef);

            Action tryWithContext = () =>
            {
                BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 1400, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                {
                    Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                    try { list = vals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                    onReady?.Invoke(list);
                });
            };

            Action tryDirectProp = () =>
            {
                BindObjProps(teamRef, new List<string> { "Players" }, 900, false, (vals, _) =>
                {
                    Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                    try { list = vals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                    if (list != null && list.Count > 0)
                    {
                        onReady?.Invoke(list);
                        return;
                    }
                    tryWithContext();
                });
            };

            if (isManagedFirstTeam)
            {
                BindPathAsync("game.GameCurrentManager.Team.Players", 700, false, (_, tv) =>
                {
                    Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                    try { list = tv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                    if (list != null && list.Count > 0)
                    {
                        onReady?.Invoke(list);
                        return;
                    }
                    tryDirectProp();
                });
                return;
            }

            tryDirectProp();
        }

        // ==================== TeamReference Auto-Unwrap ====================
        private void UnwrapTeamRefIfNeeded(InteropReference iref, Action<InteropReference> onUnwrapped)
        {
            if (iref == null || !IsTeamReference(iref))
            {
                onUnwrapped(iref);
                return;
            }

            BindObjProps(iref, new List<string> { "Club", "Nation" }, 400, false, (vals, _) =>
            {
                InteropReference unwrapped = null;
                try
                {
                    unwrapped = vals.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>();
                    if (unwrapped == null)
                        unwrapped = vals.GetValueOrDefault("Nation")?.Get()?.TryCast<InteropReference>();
                }
                catch { }
                onUnwrapped(unwrapped ?? iref);
            });
        }

        // ==================== Shared Database Reference & Game Date Helpers ====================
        private void EnsureSaveGuidThen(Action onReady, Action<string> onError)
        {
            if (_saveGuid != 0)
            {
                onReady();
                return;
            }
            BindPathAsync("game.GameCurrentManager.ManagedClubTeam.Club", 400, false, (_, ctv) =>
            {
                try { CaptureSaveGuid(ctv?.Get()?.TryCast<InteropReference>()); } catch { }
                if (_saveGuid != 0) { onReady(); return; }

                BindPathAsync("game.GameCurrentManager", 400, false, (_, mtv) =>
                {
                    try { CaptureSaveGuid(mtv?.Get()?.TryCast<InteropReference>()); } catch { }
                    if (_saveGuid != 0) { onReady(); return; }

                    BindPathAsync("IGE.IGEObject", 400, false, (_, vtv) =>
                    {
                        try { CaptureSaveGuid(vtv?.Get()?.TryCast<InteropReference>()); } catch { }
                        if (_saveGuid != 0)
                            onReady();
                        else
                            onError("No active save loaded");
                    });
                });
            });
        }

        private InteropReference CreateDbRef(EntityCategory cat, int index)
        {
            if (index < 0 || index > RefKeyHelper.MaxDbIndex)
                throw new ArgumentOutOfRangeException(nameof(index), $"Database index {index} out of valid range [0..{RefKeyHelper.MaxDbIndex}]");

            InteropReference r;
            int tableType;
            switch (cat)
            {
                case EntityCategory.Club:
                    r = new ClubReference(index);
                    tableType = (int)DatabaseTableType.Club;
                    break;
                case EntityCategory.Competition:
                    r = new CompReference(index);
                    tableType = (int)DatabaseTableType.Comp;
                    break;
                case EntityCategory.Nation:
                    r = new NationReference(index);
                    tableType = (int)DatabaseTableType.Nation;
                    break;
                case EntityCategory.NationalTeam:
                    r = new NationalTeamContainerReference(index);
                    tableType = (int)DatabaseTableType.NationalTeamContainer;
                    break;
                case EntityCategory.Person:
                    r = new PersonReference(index);
                    tableType = (int)DatabaseTableType.Person;
                    break;
                default:
                    throw new ArgumentException($"Unsupported database entity category: {cat}");
            }
            if (_saveGuid != 0) r.SetValue(1198877028u, _saveGuid);
            r.SetValue(1685218662u, (tableType << 24) | (index & 0x00FFFFFF));
            return r;
        }

        private InteropReference CreateDbRecordRef(int tableType, int index)
        {
            if (!DbTableTypeHelper.IsValidDbTableType(tableType))
                throw new ArgumentException($"Unsupported DatabaseTableType: {tableType}");
            if (index < 0 || index > RefKeyHelper.MaxDbIndex)
                throw new ArgumentOutOfRangeException(nameof(index), $"Database index {index} out of valid range [0..{RefKeyHelper.MaxDbIndex}]");

            InteropReference r;
            switch ((DatabaseTableType)tableType)
            {
                case DatabaseTableType.Award: r = new AwardReference(index); break;
                case DatabaseTableType.Person: r = new PersonReference(index); break;
                case DatabaseTableType.City: r = new CityReference(index); break;
                case DatabaseTableType.Club: r = new ClubReference(index); break;
                case DatabaseTableType.Continent: r = new ContinentReference(index); break;
                case DatabaseTableType.MediaSource: r = new MediaSourceReference(index); break;
                case DatabaseTableType.Language: r = new LanguageReference(index); break;
                case DatabaseTableType.NationalTeamContainer: r = new NationalTeamContainerReference(index); break;
                case DatabaseTableType.Nation: r = new NationReference(index); break;
                case DatabaseTableType.Derby: r = new DerbyReference(index); break;
                case DatabaseTableType.Region: r = new RegionReference(index); break;
                case DatabaseTableType.Stadium: r = new StadiumReference(index); break;
                case DatabaseTableType.StageName: r = new StageNameReference(index); break;
                case DatabaseTableType.Team: r = new TeamReference(index); break;
                case DatabaseTableType.Comp: r = new CompReference(index); break;
                case DatabaseTableType.LocalRegion: r = new LocalRegionReference(index); break;
                case DatabaseTableType.Agreement: r = new AgreementReference(index); break;
                case DatabaseTableType.FixtureName: r = new FixtureNameReference(index); break;
                default:
                    r = new DatabaseRecordReference((DatabaseTableType)tableType, index);
                    break;
            }
            if (_saveGuid != 0) r.SetValue(1198877028u, _saveGuid);
            r.SetValue(1685218662u, (tableType << 24) | (index & 0x00FFFFFF));
            return r;
        }

        private void ResolveGenericDbRecordRef(
            string recordRefKey,
            int? explicitTableType,
            int? explicitDbIndex,
            Action<InteropReference, string> onResolved)
        {
            if (!string.IsNullOrWhiteSpace(recordRefKey))
            {
                string key = recordRefKey.Trim();
                if (_entityCache.TryGetValue(key, out var cached) && cached != null)
                {
                    onResolved(cached, null);
                    return;
                }
                if (DbTableTypeHelper.TryParseGenericDbRefKey(key, out int parsedTt, out int parsedIdx))
                {
                    EnsureSaveGuidThen(() =>
                    {
                        try
                        {
                            var r = CreateDbRecordRef(parsedTt, parsedIdx);
                            CacheEntity(key, r);
                            onResolved(r, null);
                        }
                        catch (Exception ex)
                        {
                            onResolved(null, $"Failed to reconstruct record '{key}': {ex.Message}");
                        }
                    }, guidErr => onResolved(null, guidErr));
                    return;
                }
            }

            if (explicitTableType.HasValue && explicitDbIndex.HasValue)
            {
                int tt = explicitTableType.Value;
                int idx = explicitDbIndex.Value;
                EnsureSaveGuidThen(() =>
                {
                    try
                    {
                        var r = CreateDbRecordRef(tt, idx);
                        string key = DbTableTypeHelper.BuildDbRecordRefKey(tt, 0, idx);
                        CacheEntity(key, r);
                        onResolved(r, null);
                    }
                    catch (Exception ex)
                    {
                        onResolved(null, $"Failed to create record ({tt}, {idx}): {ex.Message}");
                    }
                }, guidErr => onResolved(null, guidErr));
                return;
            }

            if (!string.IsNullOrWhiteSpace(recordRefKey))
            {
                ResolveEntity("", recordRefKey, onResolved);
                return;
            }

            onResolved(null, "Missing database record reference ('recordRefKey' or 'dbTableType' + 'dbIndex')");
        }

        private void EnsureGameDateIsoThen(Action<string> onReady)
        {
            if (GameDateFormatHelper.IsCachedGameDateFresh(_cachedGameDateIso, _cachedGameDateTickMs, GetGameDateTickMs()))
            {
                onReady(_cachedGameDateIso);
                return;
            }
            BindPathAsync("game.CurrentGameDate", 350, false, (_, tv) =>
            {
                string iso = "";
                try
                {
                    string raw = FormatDateOrStr(tv);
                    if (GameDateFormatHelper.TryParseToIsoDate(raw, out string parsed))
                    {
                        iso = parsed;
                        SetCachedGameDateIso(parsed);
                    }
                }
                catch { }
                if (!string.IsNullOrEmpty(iso))
                {
                    onReady(iso);
                    return;
                }

                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null)
                {
                    onReady(_cachedGameDateIso ?? "");
                    return;
                }
                var fmtCtx = new Dictionary<string, TypedValue>
                {
                    ["format"] = TypedValue.Create(GameDateFormatHelper.PreferredDateFormatToken)
                };
                BindObjPropsWithContextCore(
                    gameRef,
                    new List<string> { "CurrentGameDateString" },
                    350,
                    false,
                    _cachedMgrRef,
                    _cachedTeamRef,
                    _cachedClubRef,
                    fmtCtx,
                    null,
                    SettleDebounceMs,
                    (dVals, __, ___) =>
                    {
                        string parsed2 = "";
                        try
                        {
                            string raw = TvToStr(dVals.GetValueOrDefault("CurrentGameDateString"));
                            if (GameDateFormatHelper.TryNormalizeDateString(raw, out string clean)
                                && GameDateFormatHelper.TryParseToIsoDate(clean, out string iso2))
                            {
                                parsed2 = iso2;
                                SetCachedGameDateIso(iso2);
                            }
                        }
                        catch { }
                        onReady(!string.IsNullOrEmpty(parsed2) ? parsed2 : (_cachedGameDateIso ?? ""));
                    });
            });
        }

        // ==================== Entity Resolution ====================
        private void ResolveEntity(string target, string refKey, Action<InteropReference, string> onResolved)
        {
            if (!string.IsNullOrWhiteSpace(refKey))
            {
                string key = refKey.Trim();
                if (_entityCache.TryGetValue(key, out var cached) && cached != null)
                {
                    onResolved(cached, null);
                    return;
                }

                if (RefKeyHelper.TryParseDbRefKey(key, out var dbCat, out int dbIdx, out long expectedUid))
                {
                    EnsureSaveGuidThen(() =>
                    {
                        InteropReference reconstructed;
                        try
                        {
                            reconstructed = CreateDbRef(dbCat, dbIdx);
                        }
                        catch (Exception ex)
                        {
                            onResolved(null, $"Failed to reconstruct entity '{key}': {ex.Message}");
                            return;
                        }

                        if (expectedUid > 0)
                        {
                            BindObjProps(reconstructed, new List<string> { "UniqueId" }, 400, false, (vals, _) =>
                            {
                                try
                                {
                                    long actualUid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    if (actualUid != expectedUid)
                                    {
                                        onResolved(null, $"Entity UID mismatch for '{key}': expected {MiniJson.Num(expectedUid)}, got {MiniJson.Num(actualUid)}");
                                        return;
                                    }
                                    CacheEntity(key, reconstructed);
                                    onResolved(reconstructed, null);
                                }
                                catch (Exception ex)
                                {
                                    onResolved(null, $"Failed to verify entity '{key}': {ex.Message}");
                                }
                            });
                            return;
                        }

                        CacheEntity(key, reconstructed);
                        onResolved(reconstructed, null);
                    }, guidErr =>
                    {
                        onResolved(null, guidErr);
                    });
                    return;
                }

                // Legacy c_<uid> / p_<uid> fallback (cached OR cold-start on-demand resolution!)
                if (RefKeyHelper.TryParseLegacyUidRefKey(key, out var legacyCat, out long legacyUid))
                {
                    ResolveLegacyUidEntity(key, legacyCat, legacyUid, onResolved);
                    return;
                }

                // Generic dbr_<tableType>_<dbIdx> reconstruction
                if (DbTableTypeHelper.TryParseGenericDbRefKey(key, out int genTt, out int genIdx))
                {
                    EnsureSaveGuidThen(() =>
                    {
                        try
                        {
                            var r = CreateDbRecordRef(genTt, genIdx);
                            CacheEntity(key, r);
                            onResolved(r, null);
                        }
                        catch (Exception ex)
                        {
                            onResolved(null, $"Failed to reconstruct record '{key}': {ex.Message}");
                        }
                    }, guidErr => onResolved(null, guidErr));
                    return;
                }

                onResolved(null, $"Entity refKey not found in cache: '{key}'");
                return;
            }

            string t = (target ?? "club").Trim().ToLowerInvariant();
            string path;
            switch (t)
            {
                case "game": path = "game"; break;
                case "application": path = "application"; break;
                case "manager": path = "game.GameCurrentManager"; break;
                case "captain": path = "game.GameCurrentManager.Team.Captain"; break;
                case "viewed": path = "IGE.IGEObject"; break;
                case "team": path = "game.GameCurrentManager.Team"; break;
                case "club":
                case "":
                    path = "game.GameCurrentManager.ManagedClubTeam.Club";
                    break;
                default:
                    onResolved(null, $"Unknown target '{target}' (and no refKey provided)");
                    return;
            }

            BindPathAsync(path, 450, false, (_, tv) =>
            {
                try
                {
                    var iref = tv?.Get()?.TryCast<InteropReference>();
                    if (iref == null) { onResolved(null, $"Could not resolve entity '{target}'"); return; }
                    CaptureSaveGuid(iref);
                    if (t == "club" || t == "") { _cachedClubRef = iref; CacheEntity("club", iref); }
                    else if (t == "manager") { _cachedMgrRef = iref; CacheEntity("manager", iref); }
                    else if (t == "team") { _cachedTeamRef = iref; }
                    else if (t == "captain") CacheEntity("captain", iref);
                    onResolved(iref, null);
                }
                catch (Exception ex)
                {
                    onResolved(null, $"Failed to resolve entity '{target}': {ex.Message}");
                }
            });
        }

        private void ResolveLegacyUidEntity(string key, EntityCategory legacyCat, long legacyUid, Action<InteropReference, string> onResolved)
        {
            if (legacyCat == EntityCategory.Club)
            {
                if (_cachedClubUid == legacyUid && _entityCache.TryGetValue("club", out var cRef) && cRef != null)
                {
                    CacheEntity(key, cRef);
                    onResolved(cRef, null);
                    return;
                }

                // Cold-start on-demand lookup of ManagedClubTeam.Club
                BindPathAsync("game.GameCurrentManager.ManagedClubTeam.Club", 450, false, (_, ctv) =>
                {
                    var clubRef = ctv?.Get()?.TryCast<InteropReference>();
                    if (clubRef == null)
                    {
                        onResolved(null, $"Entity refKey not found in cache: '{key}'");
                        return;
                    }
                    CaptureSaveGuid(clubRef);
                    CacheEntity("club", clubRef);
                    BindObjProps(clubRef, new List<string> { "UniqueId" }, 350, false, (vals, __) =>
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        if (uid > 0) _cachedClubUid = uid;
                        if (uid == legacyUid)
                        {
                            CacheEntity(key, clubRef);
                            onResolved(clubRef, null);
                        }
                        else
                        {
                            onResolved(null, $"Entity refKey not found in cache: '{key}'");
                        }
                    });
                });
                return;
            }

            if (legacyCat == EntityCategory.Person)
            {
                if (_cachedManagerUid == legacyUid && _entityCache.TryGetValue("manager", out var mRef) && mRef != null)
                {
                    CacheEntity(key, mRef);
                    onResolved(mRef, null);
                    return;
                }
                if (_cachedCaptainUid == legacyUid && _entityCache.TryGetValue("captain", out var capRef) && capRef != null)
                {
                    CacheEntity(key, capRef);
                    onResolved(capRef, null);
                    return;
                }

                // Cold-start on-demand lookup: GameCurrentManager + Team.Players (with [human] context!)
                EnsureContextRefsThen(() =>
                {
                    InteropReference mgrObj = _cachedMgrRef;
                    Action<Il2CppSystem.Collections.Generic.List<TypedValue>> probeCandidates = playersList =>
                    {
                        var candidates = new List<(string alias, InteropReference iref)>();
                        if (mgrObj != null) candidates.Add(("manager", mgrObj));
                        if (playersList != null)
                        {
                            for (int i = 0; i < playersList.Count; i++)
                            {
                                var pr = playersList[i]?.Get()?.TryCast<InteropReference>();
                                if (pr != null) candidates.Add((null, pr));
                            }
                        }

                        if (candidates.Count == 0)
                        {
                            onResolved(null, $"Entity refKey not found in cache: '{key}'");
                            return;
                        }

                        int probeRem = candidates.Count;
                        InteropReference matched = null;
                        for (int i = 0; i < candidates.Count; i++)
                        {
                            var pair = candidates[i];
                            CaptureSaveGuid(pair.iref);
                            BindObjProps(pair.iref, new List<string> { "UniqueId" }, 350, false, (vals, _) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    if (uid > 0)
                                    {
                                        if (pair.alias == "manager")
                                        {
                                            _cachedManagerUid = uid;
                                            CacheEntity("manager", pair.iref);
                                        }
                                        CacheEntity($"p_{MiniJson.Num(uid)}", pair.iref);
                                        int dbIdx = ExtractCategoryDbIndex(pair.iref, EntityCategory.Person);
                                        if (dbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx), pair.iref);
                                    }
                                    if (uid == legacyUid)
                                        Interlocked.CompareExchange(ref matched, pair.iref, null);
                                }
                                finally
                                {
                                    if (Interlocked.Decrement(ref probeRem) == 0)
                                    {
                                        if (matched != null)
                                        {
                                            CacheEntity(key, matched);
                                            onResolved(matched, null);
                                        }
                                        else
                                        {
                                            onResolved(null, $"Entity refKey not found in cache: '{key}'");
                                        }
                                    }
                                }
                            });
                        }
                    };

                    if (_cachedTeamRef != null)
                    {
                        BindObjPropsWithContext(_cachedTeamRef, new List<string> { "Players" }, 450, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tVals, _) =>
                        {
                            Il2CppSystem.Collections.Generic.List<TypedValue> playersList = null;
                            try { playersList = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                            probeCandidates(playersList);
                        });
                    }
                    else
                    {
                        probeCandidates(null);
                    }
                });
                return;
            }

            onResolved(null, $"Entity refKey not found in cache: '{key}'");
        }

        private List<EditorFieldReference> ExtractRefList(TypedValue tv)
        {
            var result = new List<EditorFieldReference>();
            var list = tv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
            if (list == null) return result;
            for (int i = 0; i < list.Count; i++)
            {
                try
                {
                    var r = list[i]?.Get()?.TryCast<EditorFieldReference>();
                    if (r != null) result.Add(r);
                }
                catch { }
            }
            return result;
        }
    }
}
