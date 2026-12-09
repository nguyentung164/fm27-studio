using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace FM27StudioBridge
{
    internal struct RamScoutCandidate
    {
        public int DbIdx;
        public long Uid;
        public int Ca;
        public int Pa;
        public int WorldRep;
        public int CurrentRep;
        public int HomeRep;
        public bool IsPlayer;
        public bool IsGk;
        public bool IsNewgen;
        public double Score;
    }

    internal sealed class RamWorldScanResult
    {
        public bool Ok;
        public int TotalPeopleScanned;
        public int MatchedBeforeCap;
        public long ElapsedMs;
        public List<RamScoutCandidate> Candidates = new List<RamScoutCandidate>();
        public string Error = "";
    }

    internal static class RamTurboScanner
    {
        // Verified PLAYING_DATA[0..14] indices for positions (ActualPlayerBase + 0x150 + idx)
        private const int PosIdxGk = 0;
        private const int PosIdxSw = 1;
        private const int PosIdxDl = 2;
        private const int PosIdxDc = 3;
        private const int PosIdxDr = 4;
        private const int PosIdxDm = 5;
        private const int PosIdxMl = 6;
        private const int PosIdxMc = 7;
        private const int PosIdxMr = 8;
        private const int PosIdxAml = 9;
        private const int PosIdxAmc = 10;
        private const int PosIdxAmr = 11;
        private const int PosIdxSt = 12;
        private const int PosIdxWbl = 13;
        private const int PosIdxWbr = 14;

        // Verified ACTUAL_PLAYER scalar offsets
        private const int PlayerHomeRepOffset = 0x25E;
        private const int PlayerCurrentRepOffset = 0x260;
        private const int PlayerWorldRepOffset = 0x262;
        private const int PlayerCaOffset = 0x264;
        private const int PlayerPaOffset = 0x266;
        private const int PlayerRequiredBytes = 0x280;

        // Verified ACTUAL_NON_PLAYER / HUMAN_NON_PLAYER scalar offsets
        private const int StaffHomeRepOffset = 0xD4;
        private const int StaffCurrentRepOffset = 0xD6;
        private const int StaffWorldRepOffset = 0xD8;
        private const int StaffCaOffset = 0xDA;
        private const int StaffPaOffset = 0xDC;
        private const int StaffRequiredBytes = 0x100;

        // Verified Hidden / Personality offsets
        private const int PlayerConsistencyIdx = 59;
        private const int PlayerImportantMatchesIdx = 62;
        private const int PlayerInjuryPronenessIdx = 63;
        private const int PersonProfessionalismOffset = 0x74;

        // Exact 16 GK archetype indices matching SimilarityHelper.GkAttrKeys
        private static readonly int[] GkSimilarityAttrIndices = new[]
        {
            36, // AttributeReflexes
            26, // AttributeHandling
            34, // AttributeOneOnOnes
            27, // AttributeAerialReach
            28, // AttributeCommandOfArea
            29, // AttributeCommunication
            30, // AttributeKicking
            31, // AttributeThrowing
            35, // AttributePositioning
            33, // AttributeDecisions
            32, // AttributeAnticipation
            68, // AttributeConcentration
            61, // AttributeAgility
            54, // AttributeJumpingReach
            37, // AttributeFirstTouch
            22  // AttributePassing
        };

        // Exact 16 Outfield archetype indices matching SimilarityHelper.OutfieldAttrKeys
        private static readonly int[] OutfieldSimilarityAttrIndices = new[]
        {
            17, // AttributeFinishing
            16, // AttributeDribbling
            22, // AttributePassing
            38, // AttributeTechnique
            37, // AttributeFirstTouch
            25, // AttributeVision
            33, // AttributeDecisions
            21, // AttributeMovement (Off The Ball)
            32, // AttributeAnticipation
            67, // AttributeComposure
            53, // AttributePace
            49, // AttributeAcceleration
            52, // AttributeStamina
            51, // AttributeStrength
            24, // AttributeTackling
            20  // AttributeMarking
        };

        // Zone bitmasks per PLAYING_DATA[0..14] matching SimilarityHelper.ExtractZones:
        // bit 0 = GK, bit 1 = DEF, bit 2 = MID, bit 3 = ATT
        private static readonly byte[] PositionZoneMasks = new byte[]
        {
            0x01, // 0: GK
            0x02, // 1: SW (DEF)
            0x02, // 2: DL (DEF)
            0x02, // 3: DC (DEF)
            0x02, // 4: DR (DEF)
            0x04, // 5: DM (MID)
            0x0C, // 6: ML (MID | ATT)
            0x04, // 7: MC (MID)
            0x0C, // 8: MR (MID | ATT)
            0x08, // 9: AML (ATT)
            0x0C, // 10: AMC (MID | ATT)
            0x08, // 11: AMR (ATT)
            0x08, // 12: ST (ATT)
            0x06, // 13: WBL (DEF | MID)
            0x06  // 14: WBR (DEF | MID)
        };

        private static readonly Dictionary<string, RamFieldSpec> PlayerBindableAttrMap;
        private static readonly Dictionary<string, RamFieldSpec> StaffBindableAttrMap;

        static RamTurboScanner()
        {
            PlayerBindableAttrMap = new Dictionary<string, RamFieldSpec>(StringComparer.OrdinalIgnoreCase);
            StaffBindableAttrMap = new Dictionary<string, RamFieldSpec>(StringComparer.OrdinalIgnoreCase);

            // ---- 1. Player Visible Technical (14) ----
            AddPlayerBindable(42, "corners", "AttributeCorners");
            AddPlayerBindable(15, "crossing", "AttributeCrossing");
            AddPlayerBindable(16, "dribbling", "AttributeDribbling");
            AddPlayerBindable(17, "finishing", "AttributeFinishing");
            AddPlayerBindable(37, "first_touch", "AttributeFirstTouch");
            AddPlayerBindable(50, "free_kick_taking", "AttributeFreeKicks", "AttributeFreeKickTaking");
            AddPlayerBindable(18, "heading", "AttributeHeading");
            AddPlayerBindable(19, "long_shots", "AttributeLongShots");
            AddPlayerBindable(45, "long_throws", "AttributeLongThrows");
            AddPlayerBindable(20, "marking", "AttributeMarking");
            AddPlayerBindable(22, "passing", "AttributePassing");
            AddPlayerBindable(23, "penalty_taking", "AttributePenaltyTaking");
            AddPlayerBindable(24, "tackling", "AttributeTackling");
            AddPlayerBindable(38, "technique", "AttributeTechnique");

            // ---- 2. Player Visible Mental (14) ----
            AddPlayerBindable(60, "aggression", "AttributeAggression");
            AddPlayerBindable(32, "anticipation", "AttributeAnticipation");
            AddPlayerBindable(58, "bravery", "AttributeBravery");
            AddPlayerBindable(67, "composure", "AttributeComposure");
            AddPlayerBindable(68, "concentration", "AttributeConcentration");
            AddPlayerBindable(33, "decisions", "AttributeDecisions");
            AddPlayerBindable(66, "determination", "AttributeDetermination");
            AddPlayerBindable(41, "flair", "AttributeFlair");
            AddPlayerBindable(55, "leadership", "AttributeLeadership");
            AddPlayerBindable(21, "off_the_ball", "AttributeMovement", "AttributeOffTheBall");
            AddPlayerBindable(35, "positioning", "AttributePositioning");
            AddPlayerBindable(43, "teamwork", "AttributeTeamwork");
            AddPlayerBindable(25, "vision", "AttributeVision");
            AddPlayerBindable(44, "work_rate", "AttributeWorkRate");

            // ---- 3. Player Visible Physical (8) ----
            AddPlayerBindable(49, "acceleration", "AttributeAcceleration");
            AddPlayerBindable(61, "agility", "AttributeAgility");
            AddPlayerBindable(57, "balance", "AttributeBalance");
            AddPlayerBindable(54, "jumping_reach", "AttributeJumpingReach");
            AddPlayerBindable(65, "natural_fitness", "AttributeNaturalFitness");
            AddPlayerBindable(53, "pace", "AttributePace");
            AddPlayerBindable(52, "stamina", "AttributeStamina");
            AddPlayerBindable(51, "strength", "AttributeStrength");

            // ---- 4. Player Visible Goalkeeping (11) ----
            AddPlayerBindable(27, "aerial_reach", "AttributeAerialReach");
            AddPlayerBindable(28, "command_of_area", "AttributeCommandOfArea");
            AddPlayerBindable(29, "communication", "AttributeCommunication");
            AddPlayerBindable(46, "eccentricity", "AttributeEccentricity");
            AddPlayerBindable(26, "handling", "AttributeHandling");
            AddPlayerBindable(30, "kicking", "AttributeKicking");
            AddPlayerBindable(34, "one_on_ones", "AttributeOneOnOnes");
            AddPlayerBindable(36, "reflexes", "AttributeReflexes");
            AddPlayerBindable(47, "rushing_out", "AttributeRushingOut");
            AddPlayerBindable(48, "punching", "AttributeTendencyToPunch", "AttributePunching");
            AddPlayerBindable(31, "throwing", "AttributeThrowing");

            // ---- 5. Player Hidden Attributes (5) ----
            AddPlayerBindable(59, "consistency", "Consistency", "AttributeConsistency");
            AddPlayerBindable(62, "important_matches", "ImportantMatches", "AttributeImportantMatches");
            AddPlayerBindable(63, "injury_proneness", "InjuryProneness", "AttributeInjuryProneness");
            AddPlayerBindable(64, "versatility", "Versatility", "AttributeVersatility");
            AddPlayerBindable(56, "dirtiness", "Dirtiness", "AttributeDirtiness");

            // ---- 6. Person Personality Attributes (8 — shared across Player & Staff) ----
            AddPersonalityBindable(0x70, "adaptability", "Adaptability", "AttributeAdaptability");
            AddPersonalityBindable(0x71, "ambition", "Ambition", "AttributeAmbition");
            AddPersonalityBindable(0x72, "loyalty", "Loyalty", "AttributeLoyalty");
            AddPersonalityBindable(0x73, "pressure", "Pressure", "AttributePressure");
            AddPersonalityBindable(0x74, "professionalism", "Professionalism", "AttributeProfessionalism");
            AddPersonalityBindable(0x75, "sportsmanship", "Sportsmanship", "AttributeSportsmanship");
            AddPersonalityBindable(0x76, "temperament", "Temperament", "AttributeTemperament");
            AddPersonalityBindable(0x77, "controversy", "Controversy", "AttributeControversy");

            // ---- 7. Staff / NonPlayer Attributes (22+ FM27 Bindable props & aliases) ----
            AddStaffBindableScaled(0x32, "staff_attacking", "Attacking", "CoachingAttacking");
            AddStaffBindableScaled(0x33, "staff_defending", "Defending", "CoachingDefending");
            AddStaffBindableScaled(0x34, "staff_fitness", "CoachingFitness", "Fitness");
            AddStaffBindableScaled(0x2B, "staff_goalkeepers", "GoalkeepingCoaching", "CoachingGoalkeepers", "Goalkeepers");
            AddStaffBindableScaled(0x35, "staff_mental_ball_control", "Possession", "CoachingMental", "Mental", "BallControl");
            AddStaffBindableScaled(0x36, "staff_technical", "Technical", "CoachingTechnical");
            AddStaffBindableScaled(0x37, "staff_tactical", "Tactical", "CoachingTactical");
            AddStaffBindableScaled(0x43, "staff_set_pieces", "SetPieces", "CoachingSetPieces");
            AddStaffBindableDirect(0x1C, "staff_youngsters", "WorkingWithYoungster", "WorkingWithYoungsters");

            AddStaffBindableDirect(0x14, "staff_discipline", "Authority", "LevelOfDiscipline", "Discipline");
            AddStaffBindableScaled(0x1D, "staff_determination", "Determination", "StaffDetermination");
            AddStaffBindableScaled(0x2E, "staff_man_management", "PeopleManagement", "ManManagement");
            AddStaffBindableScaled(0x2F, "staff_motivating", "Motivating");
            AddStaffBindableScaled(0x2C, "staff_jpa", "JudgingPlayerAbility");
            AddStaffBindableScaled(0x2D, "staff_jpp", "JudgingPlayerPotential");
            AddStaffBindableScaled(0x42, "staff_jsa", "JudgingStaffAbility");
            AddStaffBindableScaled(0x41, "staff_negotiating", "Negotiating");
            AddStaffBindableScaled(0x31, "staff_tactical_knowledge", "TacticalKnowledge");
            AddStaffBindableScaled(0x30, "staff_physiotherapy", "Physiotherapy");
            AddStaffBindableScaled(0x3F, "staff_sports_science", "SportsScience");
            AddStaffBindableScaled(0x3C, "staff_analysing_data", "AnalysingData", "AnalyzingData");
            AddStaffBindableScaled(0x3B, "staff_versatility", "Versatility", "StaffVersatility");
        }

        private static void AddPlayerBindable(int playingDataIdx, string canonicalKey, params string[] propNames)
        {
            var spec = new RamFieldSpec(
                canonicalKey,
                RamFieldTargetBase.ActualPlayerBase,
                RamFieldRegistry.ActualPlayerAttrBaseOffset + playingDataIdx,
                RamFieldEncoding.ByteScaledPlayer,
                1,
                20);
            for (int i = 0; i < propNames.Length; i++)
                PlayerBindableAttrMap[propNames[i]] = spec;
        }

        private static void AddPersonalityBindable(int personOffset, string canonicalKey, params string[] propNames)
        {
            var spec = new RamFieldSpec(
                canonicalKey,
                RamFieldTargetBase.PersonBase,
                personOffset,
                RamFieldEncoding.ByteDirect,
                1,
                20);
            for (int i = 0; i < propNames.Length; i++)
            {
                PlayerBindableAttrMap[propNames[i]] = spec;
                StaffBindableAttrMap[propNames[i]] = spec;
            }
        }

        private static void AddStaffBindableScaled(int offset, string canonicalKey, params string[] propNames)
        {
            var spec = new RamFieldSpec(
                canonicalKey,
                RamFieldTargetBase.ActualNonPlayerBase,
                offset,
                RamFieldEncoding.ByteScaledNonPlayer,
                1,
                20);
            for (int i = 0; i < propNames.Length; i++)
                StaffBindableAttrMap[propNames[i]] = spec;
        }

        private static void AddStaffBindableDirect(int offset, string canonicalKey, params string[] propNames)
        {
            var spec = new RamFieldSpec(
                canonicalKey,
                RamFieldTargetBase.ActualNonPlayerBase,
                offset,
                RamFieldEncoding.ByteDirect,
                1,
                20);
            for (int i = 0; i < propNames.Length; i++)
                StaffBindableAttrMap[propNames[i]] = spec;
        }

        public static bool TryGetBindableAttrSpec(string propName, bool forStaff, out RamFieldSpec spec)
        {
            spec = null;
            if (string.IsNullOrWhiteSpace(propName)) return false;
            string key = propName.Trim();
            return forStaff
                ? StaffBindableAttrMap.TryGetValue(key, out spec)
                : PlayerBindableAttrMap.TryGetValue(key, out spec);
        }

        private struct CachedVtableInfo
        {
            public bool Valid;
            public PersonRamClass RamClass;
            public int SubObjOffset;
        }

        private struct CompiledAttrFilter
        {
            public RamFieldSpec Spec;
            public int MinVal;
            public bool LockedZeroOnHuman;
        }

        private static CachedVtableInfo ResolveVtableCached(
            ILiveRamAccessor mem,
            ResolvedGamePluginLayout layout,
            Dictionary<IntPtr, CachedVtableInfo> cache,
            IntPtr vtPtr)
        {
            if (cache.TryGetValue(vtPtr, out var cached))
                return cached;

            var info = default(CachedVtableInfo);
            if (vtPtr != IntPtr.Zero)
            {
                IntPtr colSlot = new IntPtr(vtPtr.ToInt64() - 8L);
                if (mem.IsReadable(colSlot, 8))
                {
                    IntPtr colPtr = mem.ReadPtr(colSlot);
                    if (colPtr != IntPtr.Zero && mem.IsReadable(colPtr, 24))
                    {
                        uint colSig = mem.ReadUInt32(colPtr);
                        int subObjOffset = mem.ReadInt32(new IntPtr(colPtr.ToInt64() + 4));
                        uint typeDescRva = mem.ReadUInt32(new IntPtr(colPtr.ToInt64() + 12));
                        if (colSig == 1U && subObjOffset >= 0 && subObjOffset <= 0x2000)
                        {
                            PersonRamClass cls = PersonRamClass.Unknown;
                            if (typeDescRva == layout.ActualPlayerTypeDescRva) cls = PersonRamClass.ActualPlayer;
                            else if (typeDescRva == layout.PlayerAndNonPlayerTypeDescRva) cls = PersonRamClass.PlayerAndNonPlayer;
                            else if (typeDescRva == layout.ActualNonPlayerTypeDescRva) cls = PersonRamClass.ActualNonPlayer;
                            else if (typeDescRva == layout.HumanNonPlayerTypeDescRva) cls = PersonRamClass.HumanNonPlayer;

                            if (cls != PersonRamClass.Unknown)
                            {
                                info.Valid = true;
                                info.RamClass = cls;
                                info.SubObjOffset = subObjOffset;
                            }
                        }
                    }
                }
            }

            cache[vtPtr] = info;
            return info;
        }

        private static int DecodeByteFast(byte raw, bool isScaled)
        {
            if (!isScaled) return raw;
            int v = ((int)raw + 2) / 5;
            if (v < 1) return 1;
            if (v > 20) return 20;
            return v;
        }

        private static int ReadAttrFast(
            ILiveRamAccessor mem,
            long fullObjAddr,
            long personAddr,
            RamFieldSpec spec,
            bool isScaled)
        {
            long addr = spec.TargetBase == RamFieldTargetBase.PersonBase
                ? personAddr + spec.Offset
                : fullObjAddr + spec.Offset;
            byte raw = mem.ReadByte(new IntPtr(addr));
            bool useScale = spec.Encoding == RamFieldEncoding.ByteScaledPlayer
                || spec.Encoding == RamFieldEncoding.ByteScaledNonPlayer;
            return DecodeByteFast(raw, useScale && isScaled);
        }

        private static bool TryCompilePositionMask(string rawPosition, out ushort mask)
        {
            mask = 0;
            if (string.IsNullOrWhiteSpace(rawPosition)) return false;

            var tokens = SimilarityHelper.ExtractPositionTokens(rawPosition);
            if (tokens.Count == 0) return false;

            ushort bits = 0;
            foreach (string tok in tokens)
            {
                switch (tok.ToUpperInvariant())
                {
                    case "GK": bits |= (1 << PosIdxGk); break;
                    case "SW":
                    case "LIB": bits |= (1 << PosIdxSw); break;
                    case "DL": bits |= (1 << PosIdxDl); break;
                    case "DC": bits |= (1 << PosIdxDc); break;
                    case "DR": bits |= (1 << PosIdxDr); break;
                    case "DM": bits |= (1 << PosIdxDm); break;
                    case "ML": bits |= (1 << PosIdxMl); break;
                    case "MC": bits |= (1 << PosIdxMc); break;
                    case "MR": bits |= (1 << PosIdxMr); break;
                    case "AML": bits |= (1 << PosIdxAml); break;
                    case "AMC": bits |= (1 << PosIdxAmc); break;
                    case "AMR": bits |= (1 << PosIdxAmr); break;
                    case "ST": bits |= (1 << PosIdxSt); break;
                    case "WBL": bits |= (1 << PosIdxWbl); break;
                    case "WBR": bits |= (1 << PosIdxWbr); break;
                    case "D":
                        bits |= (1 << PosIdxDl) | (1 << PosIdxDc) | (1 << PosIdxDr);
                        break;
                    case "WB":
                        bits |= (1 << PosIdxWbl) | (1 << PosIdxWbr);
                        break;
                    case "M":
                        bits |= (1 << PosIdxMl) | (1 << PosIdxMc) | (1 << PosIdxMr);
                        break;
                    case "AM":
                        bits |= (1 << PosIdxAml) | (1 << PosIdxAmc) | (1 << PosIdxAmr);
                        break;
                    default:
                        // Unmapped position token -> disable RAM position filter so Stage 2 enforces it with 0 false negatives
                        mask = 0;
                        return false;
                }
            }

            mask = bits;
            return bits != 0;
        }

        private static bool MatchesPositionMask(ILiveRamAccessor mem, long attrBaseAddr, ushort posMask)
        {
            for (int idx = 0; idx < 15; idx++)
            {
                if ((posMask & (1 << idx)) == 0) continue;
                if (mem.ReadByte(new IntPtr(attrBaseAddr + idx)) >= 14)
                    return true;
            }
            return false;
        }

        private static void ReadNaturalPositionsAndZones(
            ILiveRamAccessor mem,
            long attrBaseAddr,
            out ushort posMask,
            out byte zoneMask)
        {
            posMask = 0;
            zoneMask = 0;
            int bestIdx = -1;
            int bestVal = 0;

            for (int idx = 0; idx < 15; idx++)
            {
                byte r = mem.ReadByte(new IntPtr(attrBaseAddr + idx));
                if (r >= 15)
                {
                    posMask |= (ushort)(1 << idx);
                    zoneMask |= PositionZoneMasks[idx];
                }
                if (r > bestVal)
                {
                    bestVal = r;
                    bestIdx = idx;
                }
            }

            if (posMask == 0 && bestIdx >= 0 && bestVal >= 10)
            {
                posMask = (ushort)(1 << bestIdx);
                zoneMask = PositionZoneMasks[bestIdx];
            }
        }

        // Returns > 0 if a is strictly better than b (higher rank), < 0 if worse, 0 if equal
        private static int CompareCandidateQuality(in RamScoutCandidate a, in RamScoutCandidate b)
        {
            int cmp = a.Score.CompareTo(b.Score);
            if (cmp != 0) return cmp;
            cmp = a.Pa.CompareTo(b.Pa);
            if (cmp != 0) return cmp;
            cmp = a.Ca.CompareTo(b.Ca);
            if (cmp != 0) return cmp;
            cmp = a.WorldRep.CompareTo(b.WorldRep);
            if (cmp != 0) return cmp;
            // Lower UID wins ties deterministically
            return b.Uid.CompareTo(a.Uid);
        }

        // Compact bounded min-heap keeping the Top K highest-ranked candidates with O(1) rejection
        private sealed class TopKCandidateHeap
        {
            private readonly RamScoutCandidate[] _items;
            private readonly int _capacity;
            private int _count;

            public TopKCandidateHeap(int capacity)
            {
                _capacity = capacity < 1 ? 1 : capacity;
                _items = new RamScoutCandidate[_capacity];
                _count = 0;
            }

            public void Offer(in RamScoutCandidate cand)
            {
                if (_count < _capacity)
                {
                    _items[_count] = cand;
                    SiftUp(_count);
                    _count++;
                    return;
                }

                // Min-heap root is the worst candidate currently retained; reject immediately if not better
                if (CompareCandidateQuality(cand, _items[0]) <= 0)
                    return;

                _items[0] = cand;
                SiftDown(0);
            }

            public List<RamScoutCandidate> ToSortedDescendingList()
            {
                var list = new List<RamScoutCandidate>(_count);
                for (int i = 0; i < _count; i++)
                    list.Add(_items[i]);
                list.Sort((a, b) => CompareCandidateQuality(b, a));
                return list;
            }

            private void SiftUp(int idx)
            {
                while (idx > 0)
                {
                    int parent = (idx - 1) >> 1;
                    // Min-heap: smaller quality floats to root
                    if (CompareCandidateQuality(_items[idx], _items[parent]) >= 0)
                        break;
                    var tmp = _items[idx];
                    _items[idx] = _items[parent];
                    _items[parent] = tmp;
                    idx = parent;
                }
            }

            private void SiftDown(int idx)
            {
                while (true)
                {
                    int left = (idx << 1) + 1;
                    if (left >= _count) break;
                    int right = left + 1;
                    int smallest = left;
                    if (right < _count && CompareCandidateQuality(_items[right], _items[left]) < 0)
                        smallest = right;
                    if (CompareCandidateQuality(_items[idx], _items[smallest]) <= 0)
                        break;
                    var tmp = _items[idx];
                    _items[idx] = _items[smallest];
                    _items[smallest] = tmp;
                    idx = smallest;
                }
            }
        }

        private static bool HasStage2OnlyFilters(ScoutFilterCriteria f)
        {
            if (f == null) return false;
            return !string.IsNullOrWhiteSpace(f.Query)
                || !string.IsNullOrWhiteSpace(f.Nationality)
                || !string.IsNullOrWhiteSpace(f.Gender)
                || f.MinAge.HasValue
                || f.MaxAge.HasValue
                || f.FreeAgentOnly
                || f.MaxWage.HasValue
                || (f.ContractExpiringMonths.HasValue && f.ContractExpiringMonths.Value > 0);
        }

        // ==================== 1. Smart Scout World Scanner ====================
        public static RamWorldScanResult ScanSmartScoutCandidates(
            HybridRamEngine engine,
            ScoutFilterCriteria filter,
            int maxCandidates)
        {
            var sw = Stopwatch.StartNew();
            var result = new RamWorldScanResult();

            if (engine == null || !engine.IsReady)
            {
                result.Error = "ram_engine_not_ready";
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            int cap = maxCandidates > 0
                ? Math.Min(maxCandidates, 4000)
                : (HasStage2OnlyFilters(filter) ? 420 : 240);

            string role = (filter?.Role ?? "").Trim().ToLowerInvariant();
            bool isStaffMode = role == "staff";
            bool isGkMode = role == "gk" || role == "goalkeeper";

            ushort posMask = 0;
            bool hasPosMask = !isStaffMode && TryCompilePositionMask(filter?.Position, out posMask);
            bool hasMinCa = filter?.MinCa.HasValue == true;
            long minCa = hasMinCa ? filter.MinCa.Value : 0;
            bool hasMaxCa = filter?.MaxCa.HasValue == true;
            long maxCa = hasMaxCa ? filter.MaxCa.Value : 0;
            bool hasMinPa = filter?.MinPa.HasValue == true;
            long minPa = hasMinPa ? filter.MinPa.Value : 0;
            bool hasMaxPa = filter?.MaxPa.HasValue == true;
            long maxPa = hasMaxPa ? filter.MaxPa.Value : 0;
            bool hasMinGap = filter?.MinGap.HasValue == true;
            long minGap = hasMinGap ? filter.MinGap.Value : 0;

            bool hasMinCons = !isStaffMode && filter?.MinConsistency.HasValue == true;
            long minCons = hasMinCons ? filter.MinConsistency.Value : 0;
            bool hasMinImp = !isStaffMode && filter?.MinImportantMatches.HasValue == true;
            long minImp = hasMinImp ? filter.MinImportantMatches.Value : 0;
            bool hasMinProf = filter?.MinProfessionalism.HasValue == true;
            long minProf = hasMinProf ? filter.MinProfessionalism.Value : 0;
            bool hasMaxInj = !isStaffMode && filter?.MaxInjuryProneness.HasValue == true;
            long maxInj = hasMaxInj ? filter.MaxInjuryProneness.Value : 20;

            string newgenFilter = (filter?.Newgen ?? "").Trim().ToLowerInvariant();
            bool requireNewgen = newgenFilter == "only" || newgenFilter == "true" || newgenFilter == "1";
            bool excludeNewgen = newgenFilter == "exclude" || newgenFilter == "false" || newgenFilter == "0" || newgenFilter == "real";

            // Pre-compile known RAM AttrFilters once (unknown properties are skipped in Stage 1 to avoid false negatives)
            CompiledAttrFilter[] compiledAttrs = null;
            if (filter?.AttrFilters != null && filter.AttrFilters.Count > 0)
            {
                var list = new List<CompiledAttrFilter>(filter.AttrFilters.Count);
                for (int i = 0; i < filter.AttrFilters.Count; i++)
                {
                    var req = filter.AttrFilters[i];
                    if (TryGetBindableAttrSpec(req.attr, isStaffMode, out var spec))
                    {
                        list.Add(new CompiledAttrFilter
                        {
                            Spec = spec,
                            MinVal = req.minVal,
                            LockedZeroOnHuman = isStaffMode && RamFieldRegistry.IsHumanManagerLockedZeroSpec(spec)
                        });
                    }
                }
                if (list.Count > 0) compiledAttrs = list.ToArray();
            }

            var layout = engine.Layout;
            IntPtr expectedPdVt = new IntPtr(engine.ModuleBase.ToInt64() + layout.PlayingDataVtableRva);
            var vtableCache = new Dictionary<IntPtr, CachedVtableInfo>(32);

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (!engine.TryGetPersonVector(out IntPtr beginPtr, out int count, out string vecErr))
                {
                    result.Error = vecErr;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    return result;
                }

                var mem = new RamReadRegionCache(engine.MemAccessor);
                long beginAddr = beginPtr.ToInt64();
                bool wholeVecReadable = count > 0 && count <= 2_000_000 && mem.IsReadable(beginPtr, count * 8);

                var heap = new TopKCandidateHeap(cap);
                int matched = 0;

                for (int i = 0; i < count; i++)
            {
                IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                    continue;

                IntPtr personPtr = mem.ReadPtr(slotAddr);
                if (personPtr == IntPtr.Zero || !mem.IsReadable(personPtr, 0x80))
                    continue;

                long personAddr = personPtr.ToInt64();
                IntPtr vtPtr = mem.ReadPtr(personPtr);
                var vtInfo = ResolveVtableCached(mem, layout, vtableCache, vtPtr);
                if (!vtInfo.Valid) continue;

                PersonRamClass cls = vtInfo.RamClass;
                bool isPlayerObj = cls == PersonRamClass.ActualPlayer || cls == PersonRamClass.PlayerAndNonPlayer;
                bool isStaffObj = cls == PersonRamClass.ActualNonPlayer || cls == PersonRamClass.HumanNonPlayer;

                if (isStaffMode)
                {
                    if (!isStaffObj) continue;
                }
                else
                {
                    if (!isPlayerObj) continue;
                }

                // Verify live dbIdx & uid
                int liveDbIdx = mem.ReadInt32(new IntPtr(personAddr + 0x08));
                if (liveDbIdx != i) continue;
                int liveUid = mem.ReadInt32(new IntPtr(personAddr + 0x0C));
                if (liveUid <= 0) continue;

                // Newgen / Regenerated bit at PERSON + 0x18 bit 3 (0x08)
                bool isNewgen = (mem.ReadByte(new IntPtr(personAddr + ExtendedRamFieldRegistry.PersonFlagsOffset)) & ExtendedRamFieldRegistry.PersonNewgenBitMask) != 0;
                if (requireNewgen && !isNewgen) continue;
                if (excludeNewgen && isNewgen) continue;

                // Professionalism lives on PERSON+0x74 (already validated by IsReadable(personPtr, 0x80))
                if (hasMinProf)
                {
                    int prof = mem.ReadByte(new IntPtr(personAddr + PersonProfessionalismOffset));
                    if (prof < minProf) continue;
                }

                long fullObjAddr = personAddr - vtInfo.SubObjOffset;
                IntPtr fullObjPtr = new IntPtr(fullObjAddr);

                if (isPlayerObj)
                {
                    if (!mem.IsReadable(fullObjPtr, PlayerRequiredBytes))
                        continue;

                    // Verify embedded PLAYING_DATA vtable
                    IntPtr livePdVt = mem.ReadPtr(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerPlayingDataVtableOffset));
                    if (livePdVt != expectedPdVt) continue;

                    int ca = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerCaOffset));
                    int rawPa = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerPaOffset));
                    int effPa = (int)ScoutFilterHelper.EffectivePotential(rawPa);

                    if (ca <= 0 && effPa <= 0) continue;
                    if (hasMinCa && ca < minCa) continue;
                    if (hasMaxCa && ca > maxCa) continue;
                    if (hasMinPa && effPa < minPa) continue;
                    if (hasMaxPa && effPa > maxPa) continue;
                    if (hasMinGap && (effPa - ca) < minGap) continue;

                    long attrBaseAddr = fullObjAddr + RamFieldRegistry.ActualPlayerAttrBaseOffset;
                    bool isGk = mem.ReadByte(new IntPtr(attrBaseAddr + PosIdxGk)) >= 15;
                    if (isGkMode && !isGk) continue;
                    if (hasPosMask && !MatchesPositionMask(mem, attrBaseAddr, posMask)) continue;

                    bool isScaled = unchecked((sbyte)mem.ReadByte(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerScaleFlagOffset))) < 0;

                    if (hasMinCons)
                    {
                        int cons = DecodeByteFast(mem.ReadByte(new IntPtr(attrBaseAddr + PlayerConsistencyIdx)), isScaled);
                        if (cons < minCons) continue;
                    }
                    if (hasMinImp)
                    {
                        int imp = DecodeByteFast(mem.ReadByte(new IntPtr(attrBaseAddr + PlayerImportantMatchesIdx)), isScaled);
                        if (imp < minImp) continue;
                    }
                    if (hasMaxInj)
                    {
                        int inj = DecodeByteFast(mem.ReadByte(new IntPtr(attrBaseAddr + PlayerInjuryPronenessIdx)), isScaled);
                        if (inj > maxInj) continue;
                    }

                    int attrSumBonus = 0;
                    if (compiledAttrs != null)
                    {
                        bool passAttrs = true;
                        for (int a = 0; a < compiledAttrs.Length; a++)
                        {
                            int val = ReadAttrFast(mem, fullObjAddr, personAddr, compiledAttrs[a].Spec, isScaled);
                            if (val < compiledAttrs[a].MinVal)
                            {
                                passAttrs = false;
                                break;
                            }
                            attrSumBonus += val;
                        }
                        if (!passAttrs) continue;
                    }

                    int homeRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerHomeRepOffset));
                    int currentRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerCurrentRepOffset));
                    int worldRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerWorldRepOffset));

                    bool isYouthSearch = filter?.MaxAge.HasValue == true && filter.MaxAge.Value <= 23;
                    bool isVeteranSearch = !isYouthSearch && filter?.MinAge.HasValue == true && filter.MinAge.Value >= 30;
                    double score;
                    if (isYouthSearch)
                    {
                        score = effPa * 2.2 + Math.Max(0, effPa - ca) * 1.8 - Math.Max(0, ca - 150) * 0.4 + worldRep / 500.0 + attrSumBonus * 0.6;
                    }
                    else if (isVeteranSearch)
                    {
                        score = ca * 1.9 + effPa * 0.7 - Math.Max(0, effPa - ca) * 1.2 + worldRep / 300.0 + attrSumBonus * 0.5;
                    }
                    else if (hasMinGap && minGap > 0)
                    {
                        score = effPa * 2.0 + Math.Max(0, effPa - ca) * 1.5 + ca * 0.5 + worldRep / 400.0 + attrSumBonus * 0.5;
                    }
                    else
                    {
                        score = effPa * 1.6 + ca * 1.2 + worldRep / 300.0 + currentRep / 600.0 + attrSumBonus * 0.5;
                    }

                    matched++;
                    var cand = new RamScoutCandidate
                    {
                        DbIdx = i,
                        Uid = liveUid,
                        Ca = ca,
                        Pa = effPa,
                        WorldRep = worldRep,
                        CurrentRep = currentRep,
                        HomeRep = homeRep,
                        IsPlayer = true,
                        IsGk = isGk,
                        IsNewgen = isNewgen,
                        Score = score
                    };
                    heap.Offer(cand);
                }
                else
                {
                    // Staff / NonPlayer path
                    if (!mem.IsReadable(fullObjPtr, StaffRequiredBytes))
                        continue;

                    int ca = mem.ReadInt16(new IntPtr(fullObjAddr + StaffCaOffset));
                    int rawPa = mem.ReadInt16(new IntPtr(fullObjAddr + StaffPaOffset));
                    int effPa = (int)ScoutFilterHelper.EffectivePotential(rawPa);

                    if (ca <= 0 && effPa <= 0) continue;
                    if (hasMinCa && ca < minCa) continue;
                    if (hasMaxCa && ca > maxCa) continue;
                    if (hasMinPa && effPa < minPa) continue;
                    if (hasMaxPa && effPa > maxPa) continue;
                    if (hasMinGap && (effPa - ca) < minGap) continue;

                    bool isScaled = (mem.ReadByte(new IntPtr(fullObjAddr + RamFieldRegistry.NonPlayerScaleFlagOffset)) & 1) != 0;
                    bool isHumanMgr = cls == PersonRamClass.HumanNonPlayer;

                    int attrSumBonus = 0;
                    if (compiledAttrs != null)
                    {
                        bool passAttrs = true;
                        for (int a = 0; a < compiledAttrs.Length; a++)
                        {
                            int val = (isHumanMgr && compiledAttrs[a].LockedZeroOnHuman)
                                ? 0
                                : ReadAttrFast(mem, fullObjAddr, personAddr, compiledAttrs[a].Spec, isScaled);
                            if (val < compiledAttrs[a].MinVal)
                            {
                                passAttrs = false;
                                break;
                            }
                            attrSumBonus += val;
                        }
                        if (!passAttrs) continue;
                    }

                    int homeRep = mem.ReadInt16(new IntPtr(fullObjAddr + StaffHomeRepOffset));
                    int currentRep = mem.ReadInt16(new IntPtr(fullObjAddr + StaffCurrentRepOffset));
                    int worldRep = mem.ReadInt16(new IntPtr(fullObjAddr + StaffWorldRepOffset));

                    double score = effPa * 1.4 + ca * 1.4 + worldRep / 300.0 + currentRep / 600.0 + attrSumBonus * 1.5;

                    matched++;
                    var cand = new RamScoutCandidate
                    {
                        DbIdx = i,
                        Uid = liveUid,
                        Ca = ca,
                        Pa = effPa,
                        WorldRep = worldRep,
                        CurrentRep = currentRep,
                        HomeRep = homeRep,
                        IsPlayer = false,
                        IsGk = false,
                        IsNewgen = isNewgen,
                        Score = score
                    };
                    heap.Offer(cand);
                }
                }

                if (engine.TryGetPersonVector(out IntPtr postBegin, out int postCount, out _)
                    && postBegin == beginPtr
                    && postCount >= count)
                {
                    sw.Stop();
                    result.Ok = true;
                    result.TotalPeopleScanned = count;
                    result.MatchedBeforeCap = matched;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    result.Candidates = heap.ToSortedDescendingList();
                    return result;
                }
            }

            sw.Stop();
            result.Ok = false;
            result.Error = "person_vec_reallocated_mid_scan";
            result.ElapsedMs = sw.ElapsedMilliseconds;
            return result;
        }

        // ==================== 2. Similar Players World Scanner ====================
        public static RamWorldScanResult ScanSimilarCandidates(
            HybridRamEngine engine,
            int sourceDbIdx,
            long sourceUid,
            int minPa,
            int maxCandidates)
        {
            var sw = Stopwatch.StartNew();
            var result = new RamWorldScanResult();

            if (engine == null || !engine.IsReady)
            {
                result.Error = "ram_engine_not_ready";
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            if (sourceDbIdx < 0 && sourceUid > 0)
            {
                engine.TryFindPersonDbIdxByUid(sourceUid, out sourceDbIdx);
            }

            if (!engine.TryResolvePerson(sourceDbIdx, sourceUid, out var srcPerson, out string srcErr))
            {
                result.Error = "source_resolve_failed: " + srcErr;
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            if (srcPerson.RamClass != PersonRamClass.ActualPlayer && srcPerson.RamClass != PersonRamClass.PlayerAndNonPlayer)
            {
                result.Error = "source_not_player";
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            var srcMem = new RamReadRegionCache(engine.MemAccessor);
            var layout = engine.Layout;
            long srcAttrBase = srcPerson.FullObjPtr.ToInt64() + RamFieldRegistry.ActualPlayerAttrBaseOffset;
            bool sourceIsGk = srcMem.ReadByte(new IntPtr(srcAttrBase + PosIdxGk)) >= 15;
            int[] attrIndices = sourceIsGk ? GkSimilarityAttrIndices : OutfieldSimilarityAttrIndices;

            ReadNaturalPositionsAndZones(srcMem, srcAttrBase, out ushort srcPosMask, out byte srcZoneMask);

            int attrCount = attrIndices.Length;
            double[] srcVec = new double[attrCount];
            double[] weights = new double[attrCount];
            double normA = 0.0;
            double weightSum = 0.0;

            for (int k = 0; k < attrCount; k++)
            {
                int sInt = DecodeByteFast(srcMem.ReadByte(new IntPtr(srcAttrBase + attrIndices[k])), srcPerson.PlayerScaled);
                if (sInt < 0) sInt = 0;
                if (sInt > 20) sInt = 20;
                double s = sInt;
                srcVec[k] = s;
                normA += s * s;
                double w = 0.5 + (s / 20.0);
                weights[k] = w;
                weightSum += w;
            }

            if (normA <= 0.0 || weightSum <= 0.0)
            {
                result.Error = "source_empty_attr_vector";
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            double sqrtNormA = Math.Sqrt(normA);
            int effMinPa = minPa > 0 ? minPa : 0;
            int cap = maxCandidates > 0 ? Math.Min(maxCandidates, 2000) : 120;

            IntPtr expectedPdVt = new IntPtr(engine.ModuleBase.ToInt64() + layout.PlayingDataVtableRva);
            var vtableCache = new Dictionary<IntPtr, CachedVtableInfo>(32);

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (!engine.TryGetPersonVector(out IntPtr beginPtr, out int count, out string vecErr))
                {
                    result.Error = vecErr;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    return result;
                }

                var mem = new RamReadRegionCache(engine.MemAccessor);
                long beginAddr = beginPtr.ToInt64();
                bool wholeVecReadable = count > 0 && count <= 2_000_000 && mem.IsReadable(beginPtr, count * 8);

                var heap = new TopKCandidateHeap(cap);
                int matched = 0;

                for (int i = 0; i < count; i++)
            {
                if (i == sourceDbIdx) continue;

                IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                    continue;

                IntPtr personPtr = mem.ReadPtr(slotAddr);
                if (personPtr == IntPtr.Zero || !mem.IsReadable(personPtr, 0x80))
                    continue;

                long personAddr = personPtr.ToInt64();
                IntPtr vtPtr = mem.ReadPtr(personPtr);
                var vtInfo = ResolveVtableCached(mem, layout, vtableCache, vtPtr);
                if (!vtInfo.Valid) continue;

                PersonRamClass cls = vtInfo.RamClass;
                if (cls != PersonRamClass.ActualPlayer && cls != PersonRamClass.PlayerAndNonPlayer)
                    continue;

                int liveDbIdx = mem.ReadInt32(new IntPtr(personAddr + 0x08));
                if (liveDbIdx != i) continue;
                int liveUid = mem.ReadInt32(new IntPtr(personAddr + 0x0C));
                if (liveUid <= 0 || liveUid == sourceUid) continue;

                long fullObjAddr = personAddr - vtInfo.SubObjOffset;
                IntPtr fullObjPtr = new IntPtr(fullObjAddr);
                if (!mem.IsReadable(fullObjPtr, PlayerRequiredBytes))
                    continue;

                IntPtr livePdVt = mem.ReadPtr(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerPlayingDataVtableOffset));
                if (livePdVt != expectedPdVt) continue;

                int ca = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerCaOffset));
                int rawPa = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerPaOffset));
                int effPa = (int)ScoutFilterHelper.EffectivePotential(rawPa);
                if (ca <= 0 && effPa <= 0) continue;
                if (effPa < effMinPa) continue;

                long attrBaseAddr = fullObjAddr + RamFieldRegistry.ActualPlayerAttrBaseOffset;
                bool candIsGk = mem.ReadByte(new IntPtr(attrBaseAddr + PosIdxGk)) >= 15;
                if (candIsGk != sourceIsGk) continue;

                bool candScaled = unchecked((sbyte)mem.ReadByte(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerScaleFlagOffset))) < 0;

                double dot = 0.0;
                double normB = 0.0;
                double weightedDiffSum = 0.0;
                for (int k = 0; k < attrCount; k++)
                {
                    int tInt = DecodeByteFast(mem.ReadByte(new IntPtr(attrBaseAddr + attrIndices[k])), candScaled);
                    if (tInt < 0) tInt = 0;
                    if (tInt > 20) tInt = 20;
                    double s = srcVec[k];
                    double t = tInt;
                    dot += s * t;
                    normB += t * t;
                    weightedDiffSum += weights[k] * (Math.Abs(s - t) / 20.0);
                }

                if (normB <= 0.0) continue;

                double cosSim = dot / (sqrtNormA * Math.Sqrt(normB));
                if (cosSim < 0.0) cosSim = 0.0;
                if (cosSim > 1.0) cosSim = 1.0;

                double wL1Sim = 1.0 - (weightedDiffSum / weightSum);
                if (wL1Sim < 0.0) wL1Sim = 0.0;
                if (wL1Sim > 1.0) wL1Sim = 1.0;

                double rawBase = (0.35 * cosSim + 0.65 * wL1Sim) * (0.30 + 0.70 * wL1Sim);
                double simScore = rawBase * 100.0;

                if (rawBase > 0.0001 && srcPosMask != 0)
                {
                    ReadNaturalPositionsAndZones(mem, attrBaseAddr, out ushort candPosMask, out byte candZoneMask);
                    if (candPosMask != 0)
                    {
                        if ((srcPosMask & candPosMask) != 0) simScore += 5.0;
                        else if ((srcZoneMask & candZoneMask) != 0) simScore += 2.0;
                        else simScore -= 5.0;
                    }
                }

                if (simScore < 0.0) simScore = 0.0;
                if (simScore > 100.0) simScore = 100.0;

                int homeRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerHomeRepOffset));
                int currentRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerCurrentRepOffset));
                int worldRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerWorldRepOffset));

                matched++;
                var cand = new RamScoutCandidate
                {
                    DbIdx = i,
                    Uid = liveUid,
                    Ca = ca,
                    Pa = effPa,
                    WorldRep = worldRep,
                    CurrentRep = currentRep,
                    HomeRep = homeRep,
                    IsPlayer = true,
                    IsGk = candIsGk,
                    Score = simScore
                };
                heap.Offer(cand);
                }

                if (engine.TryGetPersonVector(out IntPtr postBegin, out int postCount, out _)
                    && postBegin == beginPtr
                    && postCount >= count)
                {
                    sw.Stop();
                    result.Ok = true;
                    result.TotalPeopleScanned = count;
                    result.MatchedBeforeCap = matched;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    result.Candidates = heap.ToSortedDescendingList();
                    return result;
                }
            }

            sw.Stop();
            result.Ok = false;
            result.Error = "person_vec_reallocated_mid_scan";
            result.ElapsedMs = sw.ElapsedMilliseconds;
            return result;
        }

        // ==================== 3. Bargains World Scanner ====================
        public static RamWorldScanResult ScanBargainCandidates(
            HybridRamEngine engine,
            int minPa,
            int maxCandidates)
        {
            var sw = Stopwatch.StartNew();
            var result = new RamWorldScanResult();

            if (engine == null || !engine.IsReady)
            {
                result.Error = "ram_engine_not_ready";
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            int effMinPa = minPa > 0 ? minPa : 0;
            int cap = maxCandidates > 0 ? Math.Min(maxCandidates, 4000) : 360;

            var layout = engine.Layout;
            IntPtr expectedPdVt = new IntPtr(engine.ModuleBase.ToInt64() + layout.PlayingDataVtableRva);
            var vtableCache = new Dictionary<IntPtr, CachedVtableInfo>(32);

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (!engine.TryGetPersonVector(out IntPtr beginPtr, out int count, out string vecErr))
                {
                    result.Error = vecErr;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    return result;
                }

                var mem = new RamReadRegionCache(engine.MemAccessor);
                long beginAddr = beginPtr.ToInt64();
                bool wholeVecReadable = count > 0 && count <= 2_000_000 && mem.IsReadable(beginPtr, count * 8);

                var heap = new TopKCandidateHeap(cap);
                int matched = 0;

                for (int i = 0; i < count; i++)
            {
                IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                    continue;

                IntPtr personPtr = mem.ReadPtr(slotAddr);
                if (personPtr == IntPtr.Zero || !mem.IsReadable(personPtr, 0x80))
                    continue;

                long personAddr = personPtr.ToInt64();
                IntPtr vtPtr = mem.ReadPtr(personPtr);
                var vtInfo = ResolveVtableCached(mem, layout, vtableCache, vtPtr);
                if (!vtInfo.Valid) continue;

                PersonRamClass cls = vtInfo.RamClass;
                if (cls != PersonRamClass.ActualPlayer && cls != PersonRamClass.PlayerAndNonPlayer)
                    continue;

                int liveDbIdx = mem.ReadInt32(new IntPtr(personAddr + 0x08));
                if (liveDbIdx != i) continue;
                int liveUid = mem.ReadInt32(new IntPtr(personAddr + 0x0C));
                if (liveUid <= 0) continue;

                long fullObjAddr = personAddr - vtInfo.SubObjOffset;
                IntPtr fullObjPtr = new IntPtr(fullObjAddr);
                if (!mem.IsReadable(fullObjPtr, PlayerRequiredBytes))
                    continue;

                IntPtr livePdVt = mem.ReadPtr(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerPlayingDataVtableOffset));
                if (livePdVt != expectedPdVt) continue;

                int ca = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerCaOffset));
                if (ca < 50) continue;

                int rawPa = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerPaOffset));
                int effPa = (int)ScoutFilterHelper.EffectivePotential(rawPa);
                if (effPa < effMinPa) continue;

                int homeRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerHomeRepOffset));
                int currentRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerCurrentRepOffset));
                int worldRep = mem.ReadInt16(new IntPtr(fullObjAddr + PlayerWorldRepOffset));
                bool isGk = mem.ReadByte(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerAttrBaseOffset + PosIdxGk)) >= 15;

                double score = effPa * 2.0 + Math.Max(0, effPa - ca) * 1.4 + ca * 0.6 + worldRep / 300.0;

                matched++;
                var cand = new RamScoutCandidate
                {
                    DbIdx = i,
                    Uid = liveUid,
                    Ca = ca,
                    Pa = effPa,
                    WorldRep = worldRep,
                    CurrentRep = currentRep,
                    HomeRep = homeRep,
                    IsPlayer = true,
                    IsGk = isGk,
                    Score = score
                };
                heap.Offer(cand);
                }

                if (engine.TryGetPersonVector(out IntPtr postBegin, out int postCount, out _)
                    && postBegin == beginPtr
                    && postCount >= count)
                {
                    sw.Stop();
                    result.Ok = true;
                    result.TotalPeopleScanned = count;
                    result.MatchedBeforeCap = matched;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    result.Candidates = heap.ToSortedDescendingList();
                    return result;
                }
            }

            sw.Stop();
            result.Ok = false;
            result.Error = "person_vec_reallocated_mid_scan";
            result.ElapsedMs = sw.ElapsedMilliseconds;
            return result;
        }
    }
}
