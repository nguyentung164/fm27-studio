using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace FM27StudioBridge
{
    /// <summary>
    /// Player partnerships ("partnership lines" on the tactics pitch).
    ///
    /// Reverse-engineered from game_plugin.dll (FM27):
    ///  - The human manager is a db::HUMAN_NON_PLAYER. Its full object embeds db::NON_PLAYING_DATA,
    ///    whose std::vector&lt;PARTNERSHIP*&gt; sits at fullObj + 0x308 (begin/end/capacity).
    ///    TACTIC::GetProperty('bMcK' PartnershipScoresForLines) reads it via `add rsi, 0x308`.
    ///  - Each PARTNERSHIP record (40 bytes, heap-allocated):
    ///      +0x00 PERSON* Player, +0x08 PERSON* Player2,
    ///      +0x10..+0x1B six int16 values: [0],[1] per-player role/position codes, [2] accumulated
    ///      partnership score (~236 per good match), [3] games played together, [4] goals for,
    ///      [5] goals against. Verified live: a pitch line appears once games >= ~6-10 and the
    ///      per-game average of [2] is high (~200+); [2] > 32767 overflows negative and hides it.
    ///      +0x1C..+0x27 padding / unused.
    ///  - PERSON records carry dbIndex at +0x08 and UID at +0x0C.
    /// </summary>
    internal sealed partial class HybridRamEngine
    {
        internal const int PartnershipVectorOffset = 0x308;
        internal const int PartnershipRecordFieldsOffset = 0x10;
        internal const int PartnershipFieldCount = 6;
        internal const int MaxPartnerships = 1024;

        internal sealed class PartnershipRecord
        {
            public IntPtr Address;
            public int Index;
            public int Db1, Db2;
            public long Uid1, Uid2;
            public ushort[] Fields = new ushort[PartnershipFieldCount];
        }

        private bool TryReadPersonIds(IntPtr person, out int dbIndex, out long uid)
        {
            dbIndex = -1;
            uid = 0;
            if (person == IntPtr.Zero || !_mem.IsReadable(person, 0x10)) return false;
            IntPtr vt = _mem.ReadPtr(person);
            long vtl = vt.ToInt64();
            long mb = _moduleBase.ToInt64();
            long maxRange = (_layout != null && _layout.SizeOfImage > 0) ? (long)_layout.SizeOfImage : 0x20000000L;
            if (vtl < mb || vtl > mb + maxRange) return false;
            dbIndex = _mem.ReadInt32(new IntPtr(person.ToInt64() + 0x08));
            uid = _mem.ReadUInt32(new IntPtr(person.ToInt64() + 0x0C));
            return dbIndex >= 0 && uid > 0;
        }

        internal bool TryReadPartnerships(long managerUid, out List<PartnershipRecord> records, out string error)
        {
            records = new List<PartnershipRecord>();
            error = "";
            if (!IsReady) { error = "ram_not_ready"; return false; }
            if (managerUid <= 0) { error = "manager_unknown"; return false; }
            if (!TryFindPersonDbIdxByUid(managerUid, out int mgrIdx)) { error = "manager_not_found"; return false; }
            if (!TryResolvePerson(mgrIdx, managerUid, out var mgr, out error)) return false;
            if (mgr.RamClass != PersonRamClass.HumanNonPlayer) { error = "manager_not_human_non_player"; return false; }

            IntPtr vecPtr = new IntPtr(mgr.FullObjPtr.ToInt64() + PartnershipVectorOffset);
            if (!_mem.IsReadable(vecPtr, 24)) { error = "vector_unreadable"; return false; }
            long begin = _mem.ReadPtr(vecPtr).ToInt64();
            long end = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 8)).ToInt64();
            long cap = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 16)).ToInt64();
            if (begin == 0 && end == 0) return true;
            if (begin <= 0 || end < begin || cap < end || ((end - begin) % 8) != 0) { error = "vector_invalid"; return false; }
            long count = (end - begin) / 8;
            if (count > MaxPartnerships) { error = "vector_too_large"; return false; }
            if (!_mem.IsReadable(new IntPtr(begin), (int)(count * 8))) { error = "vector_data_unreadable"; return false; }

            for (int i = 0; i < count; i++)
            {
                IntPtr rec = _mem.ReadPtr(new IntPtr(begin + i * 8L));
                if (rec == IntPtr.Zero || !_mem.IsReadable(rec, 0x1C)) continue;
                var r = new PartnershipRecord { Address = rec, Index = i };
                IntPtr p1 = _mem.ReadPtr(rec);
                IntPtr p2 = _mem.ReadPtr(new IntPtr(rec.ToInt64() + 8));
                if (!TryReadPersonIds(p1, out r.Db1, out r.Uid1) || !TryReadPersonIds(p2, out r.Db2, out r.Uid2))
                {
                    // Skip stale/retired/unreadable historical entries rather than wiping every valid partnership.
                    continue;
                }
                for (int f = 0; f < PartnershipFieldCount; f++)
                    r.Fields[f] = unchecked((ushort)_mem.ReadInt16(new IntPtr(rec.ToInt64() + PartnershipRecordFieldsOffset + f * 2)));
                records.Add(r);
            }
            return true;
        }

        /// <summary>Overwrites uint16 fields of one existing partnership (identified by both player UIDs and optional vector index).</summary>
        internal bool TryWritePartnership(long managerUid, long uid1, long uid2, Dictionary<int, int> values, out PartnershipRecord updated, out string error, int targetIndex = -1)
        {
            updated = null;
            if (RamWritesDisabled) { error = "ram_writes_disabled"; return false; }
            if (!TryReadPartnerships(managerUid, out var records, out error)) return false;
            PartnershipRecord target = null;
            if (targetIndex >= 0)
            {
                foreach (var r in records)
                {
                    bool samePair = (r.Uid1 == uid1 && r.Uid2 == uid2) || (r.Uid1 == uid2 && r.Uid2 == uid1);
                    if (r.Index == targetIndex && samePair) { target = r; break; }
                }
                if (target == null) { error = "partnership_index_stale"; return false; }
            }
            else
            {
                foreach (var r in records)
                {
                    if ((r.Uid1 == uid1 && r.Uid2 == uid2) || (r.Uid1 == uid2 && r.Uid2 == uid1)) { target = r; break; }
                }
            }
            if (target == null) { error = "partnership_not_found"; return false; }
            if (!_mem.IsWritable(new IntPtr(target.Address.ToInt64() + PartnershipRecordFieldsOffset), PartnershipFieldCount * 2))
            {
                error = "record_not_writable";
                return false;
            }
            foreach (var kv in values)
            {
                if (kv.Key < 0 || kv.Key >= PartnershipFieldCount) { error = "bad_field_index"; return false; }
                // Stored as signed int16: values above 32767 turn negative and hide the partnership line.
                if (kv.Value < 0 || kv.Value > short.MaxValue) { error = "bad_field_value"; return false; }
            }
            foreach (var kv in values)
            {
                _mem.WriteInt16(new IntPtr(target.Address.ToInt64() + PartnershipRecordFieldsOffset + kv.Key * 2), unchecked((short)(ushort)kv.Value));
                target.Fields[kv.Key] = (ushort)kv.Value;
            }
            updated = target;
            return true;
        }
    }

    internal sealed partial class BridgeController
    {
        private static void AppendPartnershipJson(
            StringBuilder sb,
            HybridRamEngine.PartnershipRecord r,
            Dictionary<int, (string name, string pos)> metaByDb = null)
        {
            sb.Append("{\"index\":").Append(r.Index)
              .Append(",\"uid1\":").Append(r.Uid1).Append(",\"dbIndex1\":").Append(r.Db1)
              .Append(",\"uid2\":").Append(r.Uid2).Append(",\"dbIndex2\":").Append(r.Db2);
            if (metaByDb != null)
            {
                if (metaByDb.TryGetValue(r.Db1, out var m1))
                {
                    if (!string.IsNullOrEmpty(m1.name)) sb.Append(",\"name1\":").Append(MiniJson.Esc(m1.name));
                    if (!string.IsNullOrEmpty(m1.pos)) sb.Append(",\"pos1\":").Append(MiniJson.Esc(m1.pos));
                }
                if (metaByDb.TryGetValue(r.Db2, out var m2))
                {
                    if (!string.IsNullOrEmpty(m2.name)) sb.Append(",\"name2\":").Append(MiniJson.Esc(m2.name));
                    if (!string.IsNullOrEmpty(m2.pos)) sb.Append(",\"pos2\":").Append(MiniJson.Esc(m2.pos));
                }
            }
            sb.Append(",\"fields\":[");
            for (int f = 0; f < r.Fields.Length; f++) { if (f > 0) sb.Append(','); sb.Append(r.Fields[f]); }
            sb.Append("]}");
        }

        /// <summary>GET /api/partnerships</summary>
        private void HandlePartnerships(Func<bool> isCancelled, Action<string> onDone)
        {
            Action runWithManager = () =>
            {
                if (isCancelled != null && isCancelled())
                {
                    onDone("{\"ok\":false,\"error\":\"cancelled\"}");
                    return;
                }
                long mgrUid = _cachedManagerUid;
                if (!_ramEngine.TryReadPartnerships(mgrUid, out var records, out string err))
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                    return;
                }

                // Prioritize active / high-games / newest partnerships when hydrating names
                // so multi-season saves never burn the 120-player budget on sold season-1 players.
                var orderedForHydration = new List<HybridRamEngine.PartnershipRecord>(records);
                orderedForHydration.Sort((a, b) =>
                {
                    int ga = a.Fields.Length > 3 ? a.Fields[3] : 0;
                    int gb = b.Fields.Length > 3 ? b.Fields[3] : 0;
                    int cmp = gb.CompareTo(ga);
                    return cmp != 0 ? cmp : b.Index.CompareTo(a.Index);
                });

                var uniqueDbs = new List<int>();
                var seenDb = new HashSet<int>();
                for (int i = 0; i < orderedForHydration.Count; i++)
                {
                    var rec = orderedForHydration[i];
                    if (rec.Db1 >= 0 && seenDb.Add(rec.Db1) && uniqueDbs.Count < 120)
                        uniqueDbs.Add(rec.Db1);
                    if (rec.Db2 >= 0 && seenDb.Add(rec.Db2) && uniqueDbs.Count < 120)
                        uniqueDbs.Add(rec.Db2);
                    if (uniqueDbs.Count >= 120) break;
                }

                var metaByDb = new Dictionary<int, (string name, string pos)>();
                Action emit = () =>
                {
                    var sb = new StringBuilder("{\"ok\":true,\"managerUid\":");
                    sb.Append(mgrUid)
                      .Append(",\"totalRecords\":").Append(records.Count)
                      .Append(",\"items\":[");
                    for (int i = 0; i < records.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        AppendPartnershipJson(sb, records[i], metaByDb);
                    }
                    sb.Append("]}");
                    onDone(sb.ToString());
                };

                if (uniqueDbs.Count == 0 || !EnsureSubsystems(out _))
                {
                    emit();
                    return;
                }

                var pProps = new List<string> { "Name", "NameSortOrder", "PositionCombinedString" };
                var metaLock = new object();
                BoundedAsyncWindow.Run(
                    uniqueDbs.Count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishSlot) =>
                    {
                        if (isCancelled != null && isCancelled()) { finishSlot(); return; }
                        int pDb = uniqueDbs[idx];
                        SI.Interop.InteropReference pRef = null;
                        try { pRef = CreateDbRef(EntityCategory.Person, pDb); } catch { }
                        if (pRef == null) { finishSlot(); return; }
                        BindObjPropsWithContext(pRef, pProps, 300, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
                        {
                            try
                            {
                                string nm = TvToStr(vals.GetValueOrDefault("Name"));
                                if (string.IsNullOrEmpty(nm)) nm = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                if (!string.IsNullOrEmpty(nm) || !string.IsNullOrEmpty(pos))
                                {
                                    lock (metaLock)
                                        metaByDb[pDb] = (nm ?? "", pos ?? "");
                                }
                            }
                            catch { }
                            finally { finishSlot(); }
                        });
                    },
                    emit);
            };

            if (_cachedManagerUid <= 0 && EnsureSubsystems(out _))
            {
                EnsureContextRefsThen(runWithManager);
            }
            else
            {
                runWithManager();
            }
        }

        /// <summary>
        /// POST /api/partnerships/set {"uid1":..,"uid2":..,"index"?:..,"f2".."f5": value}
        /// Only edits numeric stat fields (score, games, goals for/against) of existing partnerships.
        /// </summary>
        private void HandlePartnershipSet(string body, Action<string> onDone)
        {
            if (_readOnlyMode) { onDone("{\"ok\":false,\"code\":\"read_only_mode\",\"error\":\"Read-only mode\"}"); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveGuidErr)) { onDone(saveGuidErr); return; }
            if (!MiniJson.TryParseFlatObject(body ?? "", out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(parseErr)}}}");
                return;
            }
            long.TryParse(dict.GetValueOrDefault("uid1"), NumberStyles.Integer, CultureInfo.InvariantCulture, out long u1);
            long.TryParse(dict.GetValueOrDefault("uid2"), NumberStyles.Integer, CultureInfo.InvariantCulture, out long u2);
            int targetIndex = -1;
            string rawIdx = dict.GetValueOrDefault("index");
            if (!string.IsNullOrWhiteSpace(rawIdx) && int.TryParse(rawIdx, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedIdx) && parsedIdx >= 0)
                targetIndex = parsedIdx;
            var values = new Dictionary<int, int>();
            // Restrict writes to f2..f5 (score, games, goals for, goals against) to protect FM27 role/position codes f0..f1.
            for (int f = 2; f < HybridRamEngine.PartnershipFieldCount; f++)
            {
                string raw = dict.GetValueOrDefault("f" + f.ToString(CultureInfo.InvariantCulture));
                if (!string.IsNullOrWhiteSpace(raw) && int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out int v))
                    values[f] = v;
            }
            if (u1 <= 0 || u2 <= 0 || values.Count == 0) { onDone("{\"ok\":false,\"error\":\"uid1, uid2 and at least one of f2..f5 are required\"}"); return; }
            if (!_ramEngine.TryWritePartnership(_cachedManagerUid, u1, u2, values, out var rec, out string err, targetIndex))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                return;
            }
            var sb = new StringBuilder("{\"ok\":true,\"item\":");
            AppendPartnershipJson(sb, rec);
            sb.Append('}');
            onDone(sb.ToString());
        }
    }
}
