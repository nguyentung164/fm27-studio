using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal enum EntityCategory
    {
        Person,
        Club,
        Competition,
        Nation,
        NationalTeam,
        Other
    }

    internal enum NumericWriteKind
    {
        None,
        Int32,
        Int64,
        UInt32,
        UInt64,
        Double
    }

    internal enum PayloadKind
    {
        Null,
        Bool,
        Int32,
        Int64,
        Double,
        String
    }

    internal sealed class DelayedTask
    {
        public long DueTicks;
        public Action Callback;
        public volatile bool Cancelled;
    }

    internal sealed class SessionEvictionTracker
    {
        private readonly object _lock = new object();
        private readonly int _maxTracked;
        private readonly Queue<long> _order = new Queue<long>();
        private readonly HashSet<long> _evicted = new HashSet<long>();

        public SessionEvictionTracker(int maxTracked = 256)
        {
            _maxTracked = Math.Max(1, maxTracked);
        }

        public int Count
        {
            get { lock (_lock) return _evicted.Count; }
        }

        public void RecordEvicted(long sessionId)
        {
            if (sessionId <= 0) return;
            lock (_lock)
            {
                if (_evicted.Contains(sessionId)) return;
                _evicted.Add(sessionId);
                _order.Enqueue(sessionId);
                while (_order.Count > _maxTracked)
                {
                    long oldest = _order.Dequeue();
                    _evicted.Remove(oldest);
                }
            }
        }

        public bool IsEvicted(long sessionId)
        {
            if (sessionId <= 0) return false;
            lock (_lock)
            {
                return _evicted.Contains(sessionId);
            }
        }

        public void Clear()
        {
            lock (_lock)
            {
                _evicted.Clear();
                _order.Clear();
            }
        }

        public static bool TryParseFieldSessionId(string fieldId, out long sessionId)
        {
            return TryParseScopedId(fieldId, "_f", out sessionId);
        }

        public static bool TryParseTableSessionId(string tableId, out long sessionId)
        {
            return TryParseScopedId(tableId, "_t", out sessionId);
        }

        public static bool TryParseRowSessionId(string rowId, out long sessionId)
        {
            return TryParseScopedId(rowId, "_r", out sessionId);
        }

        public static bool TryParseAnySessionId(string id, out long sessionId)
        {
            return TryParseScopedId(id, "_f", out sessionId)
                || TryParseScopedId(id, "_t", out sessionId)
                || TryParseScopedId(id, "_r", out sessionId);
        }

        private static bool TryParseScopedId(string scopedId, string marker, out long sessionId)
        {
            sessionId = 0;
            if (string.IsNullOrEmpty(scopedId)) return false;
            if (scopedId.Length < 5 || scopedId[0] != 's') return false;

            int sep = scopedId.IndexOf(marker, 1, StringComparison.Ordinal);
            if (sep <= 1 || sep + marker.Length >= scopedId.Length) return false;

            for (int i = 1; i < sep; i++)
            {
                char c = scopedId[i];
                if (c < '0' || c > '9') return false;
            }
            for (int i = sep + marker.Length; i < scopedId.Length; i++)
            {
                char c = scopedId[i];
                if (c < '0' || c > '9') return false;
            }

            if (!long.TryParse(scopedId.Substring(1, sep - 1), NumberStyles.None, CultureInfo.InvariantCulture, out long sid) || sid <= 0)
                return false;
            if (!long.TryParse(scopedId.Substring(sep + marker.Length), NumberStyles.None, CultureInfo.InvariantCulture, out long seq) || seq <= 0)
                return false;

            sessionId = sid;
            return true;
        }
    }

    internal sealed class BindingScope
    {
        private readonly object _lock = new object();
        private readonly List<(Bindings.Key key, Bindings.ValueChangedCallback cb)> _handles = new List<(Bindings.Key, Bindings.ValueChangedCallback)>();
        private readonly List<Bindings.Key> _roots = new List<Bindings.Key>();
        private volatile bool _disposed;

        public bool IsDisposed => _disposed;

        public int HandleCount
        {
            get { lock (_lock) return _handles.Count; }
        }

        public bool AddHandle(Bindings.Key key, Bindings.ValueChangedCallback cb)
        {
            lock (_lock)
            {
                if (_disposed) return false;
                _handles.Add((key, cb));
                return true;
            }
        }

        public bool AddRoot(Bindings.Key rootKey)
        {
            lock (_lock)
            {
                if (_disposed) return false;
                _roots.Add(rootKey);
                return true;
            }
        }

        public void Dispose(BindingSubsystem bindings)
        {
            List<(Bindings.Key key, Bindings.ValueChangedCallback cb)> handles;
            List<Bindings.Key> roots;
            lock (_lock)
            {
                if (_disposed) return;
                _disposed = true;
                handles = new List<(Bindings.Key, Bindings.ValueChangedCallback)>(_handles);
                roots = new List<Bindings.Key>(_roots);
                _handles.Clear();
                _roots.Clear();
            }

            if (bindings == null) return;
            for (int i = handles.Count - 1; i >= 0; i--)
            {
                try
                {
                    var k = handles[i].key;
                    bindings.Unbind(ref k, handles[i].cb);
                }
                catch { }
            }
            for (int i = roots.Count - 1; i >= 0; i--)
            {
                try
                {
                    var rk = roots[i];
                    bindings.Remove(ref rk);
                }
                catch { }
            }
        }
    }

    internal struct SectionTreeHop
    {
        public string ListProp; // "Sections", "SegmentedSections", "Fields", "Rows", or the section group at hop 0
        public int Index;
        public string KitNodeName;
    }

    internal static class WriteRefreshPathHelper
    {
        public static bool IsPathAncestorOrMatch(string curPath, string targetPath)
        {
            if (string.IsNullOrWhiteSpace(targetPath)) return true;
            if (string.IsNullOrWhiteSpace(curPath)) return true;
            string cur = curPath.Trim();
            string tgt = targetPath.Trim();
            if (string.Equals(cur, tgt, StringComparison.OrdinalIgnoreCase)) return true;
            return tgt.Length > cur.Length + 3
                && tgt.StartsWith(cur, StringComparison.OrdinalIgnoreCase)
                && tgt.Substring(cur.Length, 3) == " > ";
        }

        public static bool ShouldTakeSyncOptionFastPath(string valueStr, string labelStr)
        {
            return !string.IsNullOrEmpty(valueStr) && !string.IsNullOrEmpty(labelStr);
        }

        public static bool IsUsableOption(string valueStr, string labelStr)
        {
            return !string.IsNullOrWhiteSpace(valueStr) || !string.IsNullOrWhiteSpace(labelStr);
        }

        private static bool TryParseNormBool(string s, out bool val)
        {
            val = false;
            if (string.IsNullOrWhiteSpace(s)) return false;
            string t = s.Trim();
            if (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1") { val = true; return true; }
            if (t.Equals("false", StringComparison.OrdinalIgnoreCase) || t == "0") { val = false; return true; }
            return false;
        }

        /// <summary>
        /// Detects when FM27 C++ silently ignored a write (requested value differs from pre-write value,
        /// yet readback remained identically equal to the pre-write value — NOT clamped to a different value).
        /// </summary>
        public static bool LooksSilentlyDropped(string kind, string preVal, string requestedVal, string readbackVal)
        {
            if (string.IsNullOrWhiteSpace(kind)
                || string.IsNullOrWhiteSpace(preVal)
                || string.IsNullOrWhiteSpace(requestedVal)
                || string.IsNullOrWhiteSpace(readbackVal))
                return false;

            string k = kind.Trim().ToLowerInvariant();
            if (k == "number" || k == "cash")
            {
                if (double.TryParse(preVal.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double preD)
                    && double.TryParse(requestedVal.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double reqD)
                    && double.TryParse(readbackVal.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double rbD))
                {
                    return Math.Abs(reqD - preD) > 1e-6 && Math.Abs(rbD - preD) <= 1e-6;
                }
                return false;
            }

            if (k == "boolean")
            {
                if (TryParseNormBool(preVal, out bool preB)
                    && TryParseNormBool(requestedVal, out bool reqB)
                    && TryParseNormBool(readbackVal, out bool rbB))
                {
                    return reqB != preB && rbB == preB;
                }
                return false;
            }

            return false;
        }

        internal enum SilentDropResolution
        {
            Accepted,
            RetryAutoHeal,
            Rejected
        }

        /// <summary>
        /// Evaluates post-write readback for silent-drop handling:
        /// - attempt == 0 with an active session -> RetryAutoHeal (refresh handle and retry once)
        /// - attempt > 0 (or non-healable) while still silently dropped -> Rejected (FM27 C++ locked/ignored the write)
        /// - otherwise -> Accepted
        /// </summary>
        public static SilentDropResolution ResolveSilentDropOutcome(
            int attempt,
            bool isTableCell,
            bool canAutoHealSession,
            string kind,
            string preVal,
            string requestedVal,
            string readbackVal)
        {
            if (!LooksSilentlyDropped(kind, preVal, requestedVal, readbackVal))
                return SilentDropResolution.Accepted;
            if (isTableCell)
                return SilentDropResolution.Rejected;
            if (attempt == 0 && canAutoHealSession)
                return SilentDropResolution.RetryAutoHeal;
            return SilentDropResolution.Rejected;
        }

        public static string FormatWriteRejectedMessage(string fieldName, string currentVal)
        {
            return $"FM27 từ chối thay đổi '{fieldName}' (giá trị vẫn là {currentVal} — trường này bị game khóa hoặc chỉ đọc)";
        }

        public static bool IsZeroNumericString(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            return double.TryParse(s.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double d)
                && Math.Abs(d) <= 1e-9;
        }

        /// <summary>
        /// Detects FM27 C++ sentinel-locked numeric fields whose live value is 0 while FM27's own
        /// metadata declares MinValue >= 1 (e.g., Human Manager's unused Negotiating/TacticalKnowledge/
        /// Physiotherapy/SportsScience attributes) or a zero-width locked range MinValue == MaxValue == 0.
        /// </summary>
        public static bool IsLockedZeroField(string valueStr, string minValueStr, string maxValueStr)
        {
            if (!IsZeroNumericString(valueStr)) return false;
            double minD = 0;
            double maxD = 0;
            bool hasMin = !string.IsNullOrWhiteSpace(minValueStr)
                && double.TryParse(minValueStr.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out minD);
            bool hasMax = !string.IsNullOrWhiteSpace(maxValueStr)
                && double.TryParse(maxValueStr.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out maxD);
            if (!hasMin) return false;
            if (minD >= 1.0 - 1e-9) return true;
            if (hasMax && Math.Abs(minD) <= 1e-9 && Math.Abs(maxD) <= 1e-9) return true;
            return false;
        }
    }

    internal sealed class EntitySession
    {
        private readonly object _lock = new object();
        private readonly HashSet<string> _fieldIds = new HashSet<string>(StringComparer.Ordinal);
        private readonly HashSet<string> _tableIds = new HashSet<string>(StringComparer.Ordinal);
        private readonly HashSet<string> _rowIds = new HashSet<string>(StringComparer.Ordinal);
        private readonly List<TableRecord> _tableRecs = new List<TableRecord>();
        private volatile bool _disposed;
        private BindingScope _activeScope;

        public long SessionId { get; }
        public string CanonicalId { get; internal set; }
        public BindingScope Scope { get { lock (_lock) return _activeScope; } }
        public InteropReference OwnerRef { get; internal set; }
        public EditorReference EditorRef { get; internal set; }
        public EntityCategory Category { get; internal set; } = EntityCategory.Other;
        public long Uid { get; internal set; }
        public int DbIndex { get; internal set; } = -1;
        public IReadOnlyList<FieldRecord> SnapshotFields { get; internal set; }
        public volatile bool NeedsWriteRefresh;
        public bool IsDisposed => _disposed;

        public EntitySession(long sessionId, string canonicalId, BindingScope scope)
        {
            SessionId = sessionId;
            CanonicalId = canonicalId;
            _activeScope = scope;
        }

        public bool CommitScope(BindingScope nextScope, BindingSubsystem bindings)
        {
            if (nextScope == null) return false;
            BindingScope oldScope;
            lock (_lock)
            {
                if (_disposed || nextScope.IsDisposed) return false;
                oldScope = _activeScope;
                _activeScope = nextScope;
            }
            if (oldScope != null && !ReferenceEquals(oldScope, nextScope))
            {
                try { oldScope.Dispose(bindings); } catch { }
            }
            return true;
        }

        public BindingScope ReplaceScope(BindingSubsystem bindings)
        {
            var nextScope = new BindingScope();
            if (!CommitScope(nextScope, bindings))
            {
                try { nextScope.Dispose(bindings); } catch { }
                return null;
            }
            return nextScope;
        }

        public bool TryAddField(string fieldId, FieldRecord rec, ConcurrentDictionary<string, FieldRecord> fieldMap, int maxFieldMapSize)
        {
            lock (_lock)
            {
                if (_disposed || (_activeScope != null && _activeScope.IsDisposed)) return false;
                if (fieldMap.Count >= maxFieldMapSize) return false;
                fieldMap[fieldId] = rec;
                _fieldIds.Add(fieldId);
                return true;
            }
        }

        public bool TryAddTable(string tableId, TableRecord rec, ConcurrentDictionary<string, TableRecord> tableMap, int maxTableMapSize)
        {
            lock (_lock)
            {
                if (_disposed || (_activeScope != null && _activeScope.IsDisposed)) return false;
                if (tableMap.Count >= maxTableMapSize) return false;
                tableMap[tableId] = rec;
                _tableIds.Add(tableId);
                if (rec != null) _tableRecs.Add(rec);
                return true;
            }
        }

        public bool TryAddRow(string rowId, RowRecord rec, ConcurrentDictionary<string, RowRecord> rowMap, int maxRowMapSize)
        {
            lock (_lock)
            {
                if (_disposed || (_activeScope != null && _activeScope.IsDisposed)) return false;
                if (rowMap.Count >= maxRowMapSize) return false;
                rowMap[rowId] = rec;
                _rowIds.Add(rowId);
                return true;
            }
        }

        public void RemoveField(string fieldId, ConcurrentDictionary<string, FieldRecord> fieldMap)
        {
            if (string.IsNullOrEmpty(fieldId)) return;
            lock (_lock)
            {
                _fieldIds.Remove(fieldId);
            }
            fieldMap.TryRemove(fieldId, out _);
        }

        public void RemoveRow(string rowId, ConcurrentDictionary<string, RowRecord> rowMap)
        {
            if (string.IsNullOrEmpty(rowId)) return;
            lock (_lock)
            {
                _rowIds.Remove(rowId);
            }
            rowMap.TryRemove(rowId, out _);
        }

        public void Dispose(BindingSubsystem bindings, ConcurrentDictionary<string, FieldRecord> fieldMap)
        {
            Dispose(bindings, fieldMap, null, null);
        }

        public void Dispose(
            BindingSubsystem bindings,
            ConcurrentDictionary<string, FieldRecord> fieldMap,
            ConcurrentDictionary<string, TableRecord> tableMap,
            ConcurrentDictionary<string, RowRecord> rowMap)
        {
            List<string> fIds;
            List<string> tIds;
            List<string> rIds;
            List<TableRecord> tRecs;
            BindingScope scopeToDispose;
            lock (_lock)
            {
                if (_disposed) return;
                _disposed = true;
                scopeToDispose = _activeScope;
                fIds = new List<string>(_fieldIds);
                tIds = new List<string>(_tableIds);
                rIds = new List<string>(_rowIds);
                tRecs = new List<TableRecord>(_tableRecs);
                _fieldIds.Clear();
                _tableIds.Clear();
                _rowIds.Clear();
                _tableRecs.Clear();
            }
            for (int i = 0; i < tRecs.Count; i++)
            {
                try { tRecs[i]?.DisposeDetail(bindings, fieldMap, rowMap); } catch { }
            }
            if (fieldMap != null)
            {
                for (int i = 0; i < fIds.Count; i++)
                    fieldMap.TryRemove(fIds[i], out _);
            }
            if (tableMap != null)
            {
                for (int i = 0; i < tIds.Count; i++)
                {
                    if (tableMap.TryRemove(tIds[i], out var tr) && tr != null)
                    {
                        try { tr.DisposeDetail(bindings, fieldMap, rowMap); } catch { }
                    }
                }
            }
            if (rowMap != null)
            {
                for (int i = 0; i < rIds.Count; i++)
                    rowMap.TryRemove(rIds[i], out _);
            }
            try { scopeToDispose?.Dispose(bindings); } catch { }
        }
    }

    internal sealed class TableRecord
    {
        public readonly object DetailLock = new object();
        public string Id;
        public long Sequence;
        public string SectionGroup;
        public string PathLabel;
        public string Name;
        public string FieldPersistentId;
        public int DbTableType = KitTableExclusionHelper.DbTableTypeCount;
        public bool AllowSort;
        public bool IsReadOnly;
        public int RowCount;
        public List<string> Columns = new List<string>();
        public EditorFieldReference FieldRef;
        public EditorReference EditorRef;
        public InteropReference OwnerRef;
        public EntitySession OwnerSession;
        public BindingScope OwnerScope;
        public BindingScope DetailScope;
        public List<string> DetailRowIds = new List<string>();
        public List<string> DetailFieldIds = new List<string>();

        public void DisposeDetail(
            BindingSubsystem bindings,
            ConcurrentDictionary<string, FieldRecord> fieldMap,
            ConcurrentDictionary<string, RowRecord> rowMap)
        {
            BindingScope prevScope;
            List<string> prevRowIds;
            List<string> prevFieldIds;
            lock (DetailLock)
            {
                prevScope = DetailScope;
                DetailScope = null;
                prevRowIds = DetailRowIds != null && DetailRowIds.Count > 0 ? new List<string>(DetailRowIds) : null;
                prevFieldIds = DetailFieldIds != null && DetailFieldIds.Count > 0 ? new List<string>(DetailFieldIds) : null;
                if (DetailRowIds != null) DetailRowIds.Clear();
                if (DetailFieldIds != null) DetailFieldIds.Clear();
            }

            if (prevFieldIds != null && fieldMap != null)
            {
                for (int i = 0; i < prevFieldIds.Count; i++)
                {
                    if (OwnerSession != null)
                        OwnerSession.RemoveField(prevFieldIds[i], fieldMap);
                    else
                        fieldMap.TryRemove(prevFieldIds[i], out _);
                }
            }
            if (prevRowIds != null && rowMap != null)
            {
                for (int i = 0; i < prevRowIds.Count; i++)
                {
                    if (OwnerSession != null)
                        OwnerSession.RemoveRow(prevRowIds[i], rowMap);
                    else
                        rowMap.TryRemove(prevRowIds[i], out _);
                }
            }
            if (prevScope != null)
            {
                try { prevScope.Dispose(bindings); } catch { }
            }
        }
    }

    internal sealed class RowRecord
    {
        public string Id;
        public int RowIndex;
        public EditorFieldReference RowRef;
        public TableRecord OwnerTable;
        public EntitySession OwnerSession;
    }

    internal sealed class FieldRecord
    {
        public string Id;
        public long Sequence;
        public string SectionGroup;
        public string PathLabel;
        public string Name;
        public string Kind; // number | boolean | string | cash | date | color | dbrecord | ref | null
        public int FieldType = -1;
        public int DbTableType = KitTableExclusionHelper.DbTableTypeCount;
        public string NumericKindName; // SignedWhole | UnsignedWhole | FloatingPoint | Invalid | ""
        public string NumericTypeName; // DynamicNumber | Single | Double | Int32 | Int64 | UInt32 | UInt64 | etc.
        public string DateTypeName; // GameDate | SI.Core.DateTime | ""
        public string FieldPersistentId;
        public int PathNameOccurrence;
        public SectionTreeHop[] TreeHops;
        public int LeafIndex = -1;
        public bool IsTableCell;
        public bool IsKitColor;
        public bool IsKitField;
        public string Value;
        public string DisplayValue;
        public bool IsReadOnly;
        public bool IsDynamicRef;
        public EditorFieldReference FieldRef;
        public EditorReference EditorRef;
        public InteropReference OwnerRef;
        public EntitySession OwnerSession;
        public BindingScope OwnerScope;
        public Bindings.Key RootKey;
        public bool HasRootKey;
        public Bindings.Key PropKey;
        public bool HasPropKey;
        public Bindings.Key InnerValueKey;
        public bool HasInnerValueKey;
        public Bindings.Key InnerDisplayKey;
        public bool HasInnerDisplayKey;
        public Bindings.Key RgbRedKey;
        public Bindings.Key RgbGreenKey;
        public Bindings.Key RgbBlueKey;
        public bool HasRgbKeys;
        public bool RgbBindAttempted;

        private Action _writeObserver;

        public void SetWriteObserver(Action cb)
        {
            Interlocked.Exchange(ref _writeObserver, cb);
        }

        public void ClearWriteObserver(Action expected)
        {
            Interlocked.CompareExchange(ref _writeObserver, null, expected);
        }

        public void NotifyChanged()
        {
            var cb = Volatile.Read(ref _writeObserver);
            if (cb != null)
            {
                try { cb(); } catch { }
            }
        }
    }
}
