using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        private const int MaxTacticsPlayers = 45;

        private static readonly string[] TacticsTeamProps = new[]
        {
            "CurrentTactic", "ActiveTactic", "Tactics", "PrimaryTactic",
            "FormationName", "TacticalStyle", "Mentality", "Name", "Players", "MatchCohesionFeedback"
        };

        private static readonly string[] TacticsObjProps = new[]
        {
            "Name", "FormationName", "Formation", "StyleName", "TacticalStyle",
            "Mentality", "Familiarity"
        };

        private static readonly string[] TacticsPlayerMetaProps = new[]
        {
            "FullName", "Name", "NameSortOrder", "UniqueId", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position", "Positions",
            "IsGoalkeeper", "PlayerCurrentAbility", "PlayerPotentialAbility",
            "CurrentAbility", "PotentialAbility",
            "Condition", "Sharpness", "MatchSharpness",
            "IsInjured", "CurrentInjury", "InjuryDescription",
            "BansOverview", "BanOverviewDefault", "SquadNumber", "PreferredSquadNumber", "ShirtNumber"
        };

        private static readonly string[] TacticsPlayerLiteMetaProps = new[]
        {
            "FullName", "Name", "NameSortOrder", "UniqueId", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position", "Positions",
            "IsGoalkeeper",
            "IsInjured", "CurrentInjury", "InjuryDescription",
            "BansOverview", "BanOverviewDefault", "SquadNumber", "PreferredSquadNumber", "ShirtNumber"
        };

        private static readonly (string JsonKey, string PrimaryProp, string FallbackProp)[] TacticsAttrMappings = new[]
        {
            // Technical (14)
            ("finishing", "AttributeFinishing", "Finishing"),
            ("firstTouch", "AttributeFirstTouch", "FirstTouch"),
            ("passing", "AttributePassing", "Passing"),
            ("dribbling", "AttributeDribbling", "Dribbling"),
            ("technique", "AttributeTechnique", "Technique"),
            ("crossing", "AttributeCrossing", "Crossing"),
            ("tackling", "AttributeTackling", "Tackling"),
            ("marking", "AttributeMarking", "Marking"),
            ("heading", "AttributeHeading", "Heading"),
            ("longShots", "AttributeLongShots", "LongShots"),
            ("corners", "AttributeCorners", "Corners"),
            ("freeKickTaking", "AttributeFreeKicks", "FreeKickTaking"),
            ("penaltyTaking", "AttributePenaltyTaking", "PenaltyTaking"),
            ("longThrows", "AttributeLongThrows", "LongThrows"),
            // Mental (14)
            ("anticipation", "AttributeAnticipation", "Anticipation"),
            ("bravery", "AttributeBravery", "Bravery"),
            ("composure", "AttributeComposure", "Composure"),
            ("concentration", "AttributeConcentration", "Concentration"),
            ("decisions", "AttributeDecisions", "Decisions"),
            ("determination", "AttributeDetermination", "Determination"),
            ("flair", "AttributeFlair", "Flair"),
            ("leadership", "AttributeLeadership", "Leadership"),
            ("offTheBall", "AttributeMovement", "OffTheBall"),
            ("positioning", "AttributePositioning", "Positioning"),
            ("teamwork", "AttributeTeamwork", "Teamwork"),
            ("vision", "AttributeVision", "Vision"),
            ("workRate", "AttributeWorkRate", "WorkRate"),
            ("aggression", "AttributeAggression", "Aggression"),
            // Physical (8)
            ("acceleration", "AttributeAcceleration", "Acceleration"),
            ("agility", "AttributeAgility", "Agility"),
            ("balance", "AttributeBalance", "Balance"),
            ("jumpingReach", "AttributeJumpingReach", "JumpingReach"),
            ("naturalFitness", "AttributeNaturalFitness", "NaturalFitness"),
            ("pace", "AttributePace", "Pace"),
            ("stamina", "AttributeStamina", "Stamina"),
            ("strength", "AttributeStrength", "Strength"),
            // Goalkeeping (11)
            ("reflexes", "AttributeReflexes", "Reflexes"),
            ("oneOnOnes", "AttributeOneOnOnes", "OneOnOnes"),
            ("handling", "AttributeHandling", "Handling"),
            ("aerialReach", "AttributeAerialReach", "AerialReach"),
            ("commandOfArea", "AttributeCommandOfArea", "CommandOfArea"),
            ("communication", "AttributeCommunication", "Communication"),
            ("kicking", "AttributeKicking", "Kicking"),
            ("throwing", "AttributeThrowing", "Throwing"),
            ("rushingOut", "AttributeRushingOut", "RushingOut"),
            ("eccentricity", "AttributeEccentricity", "Eccentricity"),
            ("punching", "AttributeTendencyToPunch", "Punching")
        };

        private static List<string> BuildTacticsPlayerPropList()
        {
            var props = new List<string>(TacticsPlayerMetaProps.Length + TacticsAttrMappings.Length * 2);
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (string p in TacticsPlayerMetaProps)
            {
                if (seen.Add(p)) props.Add(p);
            }
            for (int i = 0; i < TacticsAttrMappings.Length; i++)
            {
                if (seen.Add(TacticsAttrMappings[i].PrimaryProp)) props.Add(TacticsAttrMappings[i].PrimaryProp);
                if (seen.Add(TacticsAttrMappings[i].FallbackProp)) props.Add(TacticsAttrMappings[i].FallbackProp);
            }
            return props;
        }

        private static int ClampTacticsAttr(long? raw)
        {
            if (!raw.HasValue) return 0;
            long v = raw.Value;
            if (v < 0) return 0;
            if (v > 20) return 20;
            return (int)v;
        }

        private int ReadTacticsAttr(Dictionary<string, TypedValue> vals, string primaryProp, string fallbackProp)
        {
            try
            {
                long? primary = TvToAttrInt(vals.GetValueOrDefault(primaryProp));
                if (primary.HasValue && primary.Value > 0) return ClampTacticsAttr(primary);
                long? fallback = TvToAttrInt(vals.GetValueOrDefault(fallbackProp));
                if (fallback.HasValue && fallback.Value > 0) return ClampTacticsAttr(fallback);
                if (primary.HasValue) return ClampTacticsAttr(primary);
                if (fallback.HasValue) return ClampTacticsAttr(fallback);
            }
            catch { }
            return 0;
        }

        private static InteropReference TryExtractTacticRef(Dictionary<string, TypedValue> tVals)
        {
            string[] refKeys = new[] { "CurrentTactic", "ActiveTactic", "PrimaryTactic" };
            for (int i = 0; i < refKeys.Length; i++)
            {
                try
                {
                    var candidate = tVals.GetValueOrDefault(refKeys[i])?.Get()?.TryCast<InteropReference>();
                    if (candidate != null) return candidate;
                }
                catch { }
            }

            try
            {
                var tacticsTv = tVals.GetValueOrDefault("Tactics");
                if (tacticsTv != null && !tacticsTv.IsNull)
                {
                    var singleRef = tacticsTv.Get()?.TryCast<InteropReference>();
                    if (singleRef != null) return singleRef;

                    var list = tacticsTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (list != null && list.Count > 0)
                    {
                        for (int i = 0; i < list.Count; i++)
                        {
                            try
                            {
                                var itemRef = list[i]?.Get()?.TryCast<InteropReference>();
                                if (itemRef != null) return itemRef;
                            }
                            catch { }
                        }
                    }
                }
            }
            catch { }

            return null;
        }

        private static List<string> ExtractPositionTokens(Dictionary<string, TypedValue> vals, string posStr)
        {
            var tokens = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            try
            {
                var posList = vals.GetValueOrDefault("Positions")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                if (posList != null && posList.Count > 0)
                {
                    int limit = Math.Min(posList.Count, 16);
                    for (int i = 0; i < limit; i++)
                    {
                        try
                        {
                            string item = TvToStr(posList[i]);
                            if (!string.IsNullOrWhiteSpace(item))
                            {
                                string trimmed = item.Trim();
                                if (seen.Add(trimmed)) tokens.Add(trimmed);
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }

            if (tokens.Count == 0 && !string.IsNullOrWhiteSpace(posStr))
            {
                string[] parts = posStr.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                for (int i = 0; i < parts.Length; i++)
                {
                    string part = parts[i].Trim();
                    if (!string.IsNullOrEmpty(part) && seen.Add(part))
                    {
                        tokens.Add(part);
                    }
                }
            }

            return tokens;
        }

        private static string FirstNonEmpty(params string[] values)
        {
            if (values == null) return "";
            for (int i = 0; i < values.Length; i++)
            {
                if (!string.IsNullOrWhiteSpace(values[i]))
                    return values[i].Trim();
            }
            return "";
        }

        private static string BuildTacticsErrorJson(string err)
        {
            return $"{{\"ok\":false,\"ramTurbo\":false,\"elapsedMs\":0,\"error\":{MiniJson.Esc(err ?? "Unknown error")},\"clubName\":\"\",\"tacticName\":\"\",\"formation\":\"\",\"tacticalStyle\":\"\",\"mentality\":\"\",\"familiarity\":0,\"players\":[]}}";
        }

        private string BuildTacticsPlayerJson(
            int idx,
            InteropReference pref,
            Dictionary<string, TypedValue> vals,
            RamPlayerTacticsSnapshot ramSnap)
        {
            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
            string fallbackKey = SafePersistentId(pref);
            if (string.IsNullOrEmpty(fallbackKey)) fallbackKey = $"tac_{MiniJson.Num(idx)}";
            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, fallbackKey);
            CacheEntity(refKey, pref);
            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

            string name = FirstNonEmpty(
                TvToStr(vals.GetValueOrDefault("Name")),
                TvToStr(vals.GetValueOrDefault("FullName")),
                TvToStr(vals.GetValueOrDefault("NameSortOrder")));
            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
            string naturalPos = FirstNonEmpty(TvToStr(vals.GetValueOrDefault("NaturalPositionShortString")));
            string pos = FirstNonEmpty(
                TvToStr(vals.GetValueOrDefault("PositionCombinedString")),
                naturalPos,
                TvToStr(vals.GetValueOrDefault("Position")));
            var posTokens = ExtractPositionTokens(vals, pos);
            bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

            long ca;
            long pa;
            long condition;
            long sharpness;
            if (ramSnap != null)
            {
                ca = ramSnap.Ca;
                pa = ramSnap.Pa;
                condition = ramSnap.Condition;
                sharpness = ramSnap.Sharpness;
            }
            else
            {
                ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility"))
                    ?? TvToLong(vals.GetValueOrDefault("CurrentAbility")) ?? 0;
                pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility"))
                    ?? TvToLong(vals.GetValueOrDefault("PotentialAbility")) ?? 0;
                condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness"))
                    ?? TvToLongOrDyn(vals.GetValueOrDefault("MatchSharpness")) ?? 0;
            }

            bool injured = TvToBool(vals.GetValueOrDefault("IsInjured"));
            string injuryDesc = "";
            if (injured)
            {
                try
                {
                    InteropReference unusedInjRef;
                    injuryDesc = ExtractSyncInjuryText(vals.GetValueOrDefault("CurrentInjury"), out unusedInjRef);
                    if (string.IsNullOrEmpty(injuryDesc))
                        injuryDesc = TvToStrOrDyn(vals.GetValueOrDefault("InjuryDescription"));
                }
                catch { }
            }

            long suspensions = ExtractActiveSuspensionCount(vals);
            bool suspended = suspensions > 0;
            long shirtNumber = TvToLong(vals.GetValueOrDefault("SquadNumber"))
                ?? TvToLong(vals.GetValueOrDefault("ShirtNumber"))
                ?? TvToLong(vals.GetValueOrDefault("PreferredSquadNumber")) ?? 0;

            var sb = new StringBuilder(1024);
            sb.Append("{");
            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
            sb.Append($"\"name\":{MiniJson.Esc(name)},");
            sb.Append($"\"age\":{MiniJson.Num(age)},");
            sb.Append($"\"position\":{MiniJson.Esc(pos)},");
            if (!string.IsNullOrEmpty(naturalPos))
                sb.Append($"\"naturalPosition\":{MiniJson.Esc(naturalPos)},");
            sb.Append("\"positions\":[");
            for (int p = 0; p < posTokens.Count; p++)
            {
                if (p > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(posTokens[p]));
            }
            sb.Append("],");
            if (ramSnap != null)
            {
                if (ramSnap.LeftFoot > 0)
                    sb.Append($"\"leftFoot\":{MiniJson.Num(ClampTacticsAttr(ramSnap.LeftFoot))},");
                if (ramSnap.RightFoot > 0)
                    sb.Append($"\"rightFoot\":{MiniJson.Num(ClampTacticsAttr(ramSnap.RightFoot))},");
                if (ramSnap.PositionRatings != null && ramSnap.PositionRatings.Count > 0)
                {
                    sb.Append("\"positionRatings\":{");
                    int prIdx = 0;
                    foreach (var kv in ramSnap.PositionRatings)
                    {
                        if (prIdx > 0) sb.Append(",");
                        sb.Append($"\"{kv.Key}\":{MiniJson.Num(ClampTacticsAttr(kv.Value))}");
                        prIdx++;
                    }
                    sb.Append("},");
                }
            }
            sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
            sb.Append($"\"ca\":{MiniJson.Num(ca)},");
            sb.Append($"\"pa\":{MiniJson.Num(pa)},");
            sb.Append($"\"condition\":{MiniJson.Num(condition)},");
            sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
            sb.Append($"\"injured\":{(injured ? "true" : "false")},");
            sb.Append($"\"injuryDescription\":{MiniJson.Esc(injuryDesc ?? "")},");
            sb.Append($"\"suspended\":{(suspended ? "true" : "false")},");
            sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
            sb.Append($"\"shirtNumber\":{MiniJson.Num(shirtNumber)},");
            sb.Append("\"attrs\":{");
            for (int a = 0; a < TacticsAttrMappings.Length; a++)
            {
                if (a > 0) sb.Append(",");
                int attrVal;
                if (ramSnap != null && ramSnap.Attrs != null
                    && ramSnap.Attrs.TryGetValue(TacticsAttrMappings[a].JsonKey, out int ramAttrVal))
                {
                    attrVal = ClampTacticsAttr(ramAttrVal);
                }
                else
                {
                    attrVal = ReadTacticsAttr(
                        vals,
                        TacticsAttrMappings[a].PrimaryProp,
                        TacticsAttrMappings[a].FallbackProp);
                }
                sb.Append($"\"{TacticsAttrMappings[a].JsonKey}\":{MiniJson.Num(attrVal)}");
            }
            sb.Append("}}");
            return sb.ToString();
        }

        // ==================== /api/tactics (v6.0 Tactical Fit & Best XI + v6.3 RAM Turbo) ====================
        private void HandleTacticsForClub(string clubRefKey, Action<string> onDone)
        {
            var sw = Stopwatch.StartNew();
            int completed = 0;
            Action<string> safeDone = json =>
            {
                if (Interlocked.Exchange(ref completed, 1) == 0 && onDone != null)
                {
                    onDone(json);
                }
            };

            if (!EnsureSubsystems(out var err))
            {
                safeDone(BuildTacticsErrorJson(err));
                return;
            }

            try
            {
                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                        {
                            if (clubRef == null)
                            {
                                safeDone(BuildTacticsErrorJson(rErr ?? "No active club found"));
                                return;
                            }

                            try
                            {
                                CaptureSaveGuid(clubRef);

                                bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                                var clubProps = new List<string> { "Name", "UniqueId", "MainTeam", "Teams" };
                                BindObjPropsWithContext(clubRef, clubProps, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                                {
                                    try
                                    {
                                        string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                                        InteropReference teamRef = null;
                                        try { teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>(); } catch { }
                                        if (teamRef == null)
                                        {
                                            try
                                            {
                                                var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                if (teams != null && teams.Count > 0)
                                                    teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                                            }
                                            catch { }
                                        }
                                        if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

                                        if (teamRef == null)
                                        {
                                            sw.Stop();
                                            safeDone($"{{\"ok\":true,\"ramTurbo\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"clubName\":{MiniJson.Esc(clubName)},\"tacticName\":\"\",\"formation\":\"\",\"tacticalStyle\":\"\",\"mentality\":\"\",\"familiarity\":0,\"players\":[]}}");
                                            return;
                                        }

                                        EmitTacticsForTeam(teamRef, clubRef, clubName, sw, safeDone);
                                    }
                                    catch (Exception ex)
                                    {
                                        safeDone(BuildTacticsErrorJson(ex.Message));
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                safeDone(BuildTacticsErrorJson(ex.Message));
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        safeDone(BuildTacticsErrorJson(ex.Message));
                    }
                });
            }
            catch (Exception ex)
            {
                safeDone(BuildTacticsErrorJson(ex.Message));
            }
        }
            private void EmitTacticsForTeam(InteropReference teamRef, InteropReference clubRef, string clubName, Stopwatch sw, Action<string> safeDone)
        {
            var teamProps = new List<string>(TacticsTeamProps);
            BindObjPropsWithContext(teamRef, teamProps, 1000, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
            {
                try
                {
                    string tacticName = "";
                    string formation = FirstNonEmpty(TvToStrOrDyn(tVals.GetValueOrDefault("FormationName")));
                    string tacticalStyle = FirstNonEmpty(TvToStrOrDyn(tVals.GetValueOrDefault("TacticalStyle")));
                    string mentality = FirstNonEmpty(TvToStrOrDyn(tVals.GetValueOrDefault("Mentality")));
                    long familiarity = 0;

                    InteropReference tacticRef = TryExtractTacticRef(tVals);

                    Il2CppSystem.Collections.Generic.List<TypedValue> initialList = null;
                    try { initialList = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }

                    Action<Il2CppSystem.Collections.Generic.List<TypedValue>> proceedWithPlayers = list =>
                    {
                        try
                        {
                            int rawCount = list != null ? list.Count : 0;
                            int count = Math.Min(Math.Max(0, rawCount), MaxTacticsPlayers);

                            var playerJsons = new string[count];
                            int ramHits = 0;
                            int branchesPending = (tacticRef != null ? 1 : 0) + (count > 0 ? 1 : 0);

                            Action emitTactics = () =>
                            {
                                sw.Stop();
                                bool usedRamTurbo = Volatile.Read(ref ramHits) > 0;
                                var valid = playerJsons.Where(x => x != null).ToList();
                                var sb = new StringBuilder(Math.Max(512, valid.Count * 768));
                                sb.Append("{\"ok\":true,");
                                sb.Append($"\"ramTurbo\":{(usedRamTurbo ? "true" : "false")},");
                                sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                                sb.Append($"\"clubName\":{MiniJson.Esc(clubName)},");
                                sb.Append($"\"tacticName\":{MiniJson.Esc(tacticName)},");
                                sb.Append($"\"formation\":{MiniJson.Esc(formation)},");
                                sb.Append($"\"tacticalStyle\":{MiniJson.Esc(tacticalStyle)},");
                                sb.Append($"\"mentality\":{MiniJson.Esc(mentality)},");
                                sb.Append($"\"familiarity\":{MiniJson.Num(familiarity)},");
                                int? cohesionPct = TeamCohesionHelper.ReadCohesionPct(tVals.GetValueOrDefault("MatchCohesionFeedback"));
                                sb.Append($"\"cohesion\":{(cohesionPct.HasValue ? MiniJson.Num(cohesionPct.Value) : "null")},");
                                sb.Append($"\"teamName\":{MiniJson.Esc(TvToStrOrDyn(tVals.GetValueOrDefault("Name")))},");
                                sb.Append("\"players\":[");
                                for (int k = 0; k < valid.Count; k++)
                                {
                                    if (k > 0) sb.Append(",");
                                    sb.Append(valid[k]);
                                }
                                sb.Append("]}");
                                safeDone(sb.ToString());
                            };

                            if (branchesPending == 0)
                            {
                                emitTactics();
                                return;
                            }

                            Action branchDone = () =>
                            {
                                if (Interlocked.Decrement(ref branchesPending) == 0)
                                {
                                    emitTactics();
                                }
                            };

                            if (tacticRef != null)
                            {
                                try
                                {
                                    var tacProps = new List<string>(TacticsObjProps);
                                    BindObjPropsWithContext(tacticRef, tacProps, 550, false, _cachedMgrRef, teamRef, clubRef, (tacVals, ___) =>
                                    {
                                        try
                                        {
                                            tacticName = FirstNonEmpty(tacticName, TvToStrOrDyn(tacVals.GetValueOrDefault("Name")));
                                            formation = FirstNonEmpty(
                                                TvToStrOrDyn(tacVals.GetValueOrDefault("FormationName")),
                                                TvToStrOrDyn(tacVals.GetValueOrDefault("Formation")),
                                                formation);
                                            tacticalStyle = FirstNonEmpty(
                                                TvToStrOrDyn(tacVals.GetValueOrDefault("StyleName")),
                                                TvToStrOrDyn(tacVals.GetValueOrDefault("TacticalStyle")),
                                                tacticalStyle);
                                            mentality = FirstNonEmpty(
                                                TvToStrOrDyn(tacVals.GetValueOrDefault("Mentality")),
                                                mentality);
                                            long? famVal = TvToLongOrDyn(tacVals.GetValueOrDefault("Familiarity"));
                                            if (famVal.HasValue && famVal.Value > 0)
                                            {
                                                familiarity = famVal.Value;
                                            }
                                        }
                                        catch { }
                                        finally { branchDone(); }
                                    });
                                }
                                catch
                                {
                                    branchDone();
                                }
                            }

                            if (count > 0)
                            {
                                bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
                                var liteProps = useRamTurbo ? new List<string>(TacticsPlayerLiteMetaProps) : null;
                                List<string> fullProps = useRamTurbo ? null : BuildTacticsPlayerPropList();

                                BoundedAsyncWindow.Run(
                                    count,
                                    BoundedAsyncWindow.DefaultBindWindow,
                                    (idx, finishSlot) =>
                                    {
                                        InteropReference pref = null;
                                        try { pref = list[idx]?.Get()?.TryCast<InteropReference>(); } catch { }
                                        if (pref == null)
                                        {
                                            finishSlot();
                                            return;
                                        }

                                        int itemDone = 0;
                                        Action completeItem = () =>
                                        {
                                            if (Interlocked.Exchange(ref itemDone, 1) == 0)
                                                finishSlot();
                                        };

                                        try
                                        {
                                            CaptureSaveGuid(pref);
                                            if (useRamTurbo)
                                            {
                                                BindObjPropsWithContext(pref, liteProps, 750, false, _cachedMgrRef, teamRef, clubRef, (vals, ___) =>
                                                {
                                                    bool handedOffToFallback = false;
                                                    try
                                                    {
                                                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                        int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                        if (_ramEngine != null && _ramEngine.IsReady && uid > 0
                                                            && _ramEngine.TryReadPlayerTacticsRam(dbIdx, uid, out var ramSnap))
                                                        {
                                                            Interlocked.Increment(ref ramHits);
                                                            playerJsons[idx] = BuildTacticsPlayerJson(idx, pref, vals, ramSnap);
                                                        }
                                                        else
                                                        {
                                                            var fallbackProps = fullProps ?? (fullProps = BuildTacticsPlayerPropList());
                                                            handedOffToFallback = true;
                                                            BindObjPropsWithContext(pref, fallbackProps, 750, false, _cachedMgrRef, teamRef, clubRef, (fVals, ____) =>
                                                            {
                                                                try
                                                                {
                                                                    playerJsons[idx] = BuildTacticsPlayerJson(idx, pref, fVals, null);
                                                                }
                                                                catch { }
                                                                finally { completeItem(); }
                                                            });
                                                        }
                                                    }
                                                    catch
                                                    {
                                                        handedOffToFallback = false;
                                                    }
                                                    finally
                                                    {
                                                        if (!handedOffToFallback)
                                                            completeItem();
                                                    }
                                                });
                                            }
                                            else
                                            {
                                                BindObjPropsWithContext(pref, fullProps, 750, false, _cachedMgrRef, teamRef, clubRef, (vals, ___) =>
                                                {
                                                    try
                                                    {
                                                        playerJsons[idx] = BuildTacticsPlayerJson(idx, pref, vals, null);
                                                    }
                                                    catch { }
                                                    finally { completeItem(); }
                                                });
                                            }
                                        }
                                        catch
                                        {
                                            completeItem();
                                        }
                                    },
                                    branchDone);
                            }
                        }
                        catch (Exception ex)
                        {
                            safeDone(BuildTacticsErrorJson(ex.Message));
                        }
                    };

                    if (initialList != null && initialList.Count > 0)
                    {
                        proceedWithPlayers(initialList);
                    }
                    else
                    {
                        ResolveTeamPlayersListThen(teamRef, clubRef, proceedWithPlayers);
                    }
                }
                catch (Exception ex)
                {
                    safeDone(BuildTacticsErrorJson(ex.Message));
                }
            });
        }
            // ==================== Team selection (Đội 1 / U21 / U18 / ĐTQG) ====================

        private static InteropReference AsLiveRef(TypedValue tv)
        {
            try
            {
                var obj = tv?.Get();
                if (obj == null) return null;
                string typeName = "";
                try { typeName = obj.GetIl2CppType()?.Name ?? ""; } catch { }
                if (typeName == "NullReference") return null;
                return obj.TryCast<InteropReference>();
            }
            catch { return null; }
        }

        /// <summary>
        /// Resolves the team a tactics request targets.
        /// scope "club" (default): index into the managed club's Teams (0 = first team).
        /// scope "nation": the managed national team (index 0) or its sibling teams (U21, U20…).
        /// </summary>
        private void ResolveTacticsTeam(string scope, int teamIndex, Action<InteropReference, InteropReference, string> onResolved)
        {
            string s = (scope ?? "club").Trim().ToLowerInvariant();
            if (s != "nation" && teamIndex <= 0)
            {
                onResolved(_cachedTeamRef, _cachedClubRef, _cachedTeamRef == null ? "No active managed team found" : null);
                return;
            }

            Action<InteropReference> pickFromClub = clubRef =>
            {
                if (clubRef == null) { onResolved(null, null, "Không tìm thấy CLB của đội"); return; }
                BindObjPropsWithContext(clubRef, new List<string> { "Teams" }, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                {
                    try
                    {
                        var teams = vals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        if (teams == null || teamIndex < 0 || teamIndex >= teams.Count)
                        {
                            onResolved(null, clubRef, $"Team index {teamIndex} out of range");
                            return;
                        }
                        var t = AsLiveRef(teams[teamIndex]);
                        onResolved(t, clubRef, t == null ? "Team not found" : null);
                    }
                    catch (Exception ex) { onResolved(null, clubRef, ex.Message); }
                });
            };

            if (s != "nation")
            {
                pickFromClub(_cachedClubRef);
                return;
            }

            if (_cachedMgrRef == null) { onResolved(null, null, "No active manager"); return; }
            BindObjProps(_cachedMgrRef, new List<string> { "ManagedNationalTeam" }, 500, false, (mVals, _) =>
            {
                var nt = AsLiveRef(mVals.GetValueOrDefault("ManagedNationalTeam"));
                if (nt == null) { onResolved(null, null, "Bạn đang không dẫn dắt đội tuyển quốc gia nào"); return; }
                BindObjProps(nt, new List<string> { "Club" }, 500, false, (nVals, __) =>
                {
                    var ntClub = AsLiveRef(nVals.GetValueOrDefault("Club"));
                    if (ntClub == null)
                    {
                        if (teamIndex <= 0) onResolved(nt, null, null);
                        else onResolved(null, null, "Không đọc được các đội của ĐTQG");
                        return;
                    }
                    pickFromClub(ntClub);
                });
            });
        }

        private void HandleTactics(string clubRefKey, Action<string> onDone, string scope, string teamIndexText)
        {
            int teamIndex = int.TryParse((teamIndexText ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int ti) ? ti : 0;
            bool isNation = string.Equals((scope ?? "").Trim(), "nation", StringComparison.OrdinalIgnoreCase);
            if (!isNation && teamIndex <= 0)
            {
                HandleTacticsForClub(clubRefKey, onDone);
                return;
            }
            if (!EnsureSubsystems(out var err)) { onDone(BuildTacticsErrorJson(err)); return; }

            var sw = Stopwatch.StartNew();
            int completed = 0;
            Action<string> safeDone = json =>
            {
                if (Interlocked.Exchange(ref completed, 1) == 0 && onDone != null) onDone(json);
            };

            EnsureContextRefsThen(() =>
            {
                ResolveTacticsTeam(scope, teamIndex, (teamRef, clubRef, rErr) =>
                {
                    if (teamRef == null) { safeDone(BuildTacticsErrorJson(rErr ?? "Team not found")); return; }
                    try
                    {
                        CaptureSaveGuid(teamRef);
                        if (clubRef == null)
                        {
                            EmitTacticsForTeam(teamRef, _cachedClubRef, "", sw, safeDone);
                            return;
                        }
                        BindObjProps(clubRef, new List<string> { "Name" }, 400, false, (cVals, _) =>
                        {
                            EmitTacticsForTeam(teamRef, clubRef, TvToStr(cVals.GetValueOrDefault("Name")), sw, safeDone);
                        });
                    }
                    catch (Exception ex) { safeDone(BuildTacticsErrorJson(ex.Message)); }
                });
            });
        }

        /// <summary>GET /api/tactics/teams — teams whose tactics the manager can edit.</summary>
        private void HandleTacticsTeams(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"teams\":[]}}"); return; }
            EnsureContextRefsThen(() =>
            {
                var entries = new List<string>();
                var entriesLock = new object();

                Action<InteropReference, string, Action> listClubTeams = (clubRef, scope, next) =>
                {
                    if (clubRef == null) { next(); return; }
                    BindObjPropsWithContext(clubRef, new List<string> { "Name", "Teams" }, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                    {
                        Il2CppSystem.Collections.Generic.List<TypedValue> teams = null;
                        try { teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                        string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                        int n = teams?.Count ?? 0;
                        if (n == 0) { next(); return; }
                        var rows = new string[n];
                        int pending = n;
                        for (int i = 0; i < n; i++)
                        {
                            int idx = i;
                            var t = AsLiveRef(teams[i]);
                            if (t == null)
                            {
                                if (Interlocked.Decrement(ref pending) == 0) finish();
                                continue;
                            }
                            BindObjProps(t, new List<string> { "Name", "TeamTypeStringDefault", "Players" }, 450, false, (tVals, __) =>
                            {
                                try
                                {
                                    int pc = 0;
                                    try { pc = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>()?.Count ?? 0; } catch { }
                                    string label = FirstNonEmpty(TvToStr(tVals.GetValueOrDefault("TeamTypeStringDefault")), TvToStr(tVals.GetValueOrDefault("Name")));
                                    rows[idx] = $"{{\"scope\":{MiniJson.Esc(scope)},\"index\":{MiniJson.Num(idx)},\"name\":{MiniJson.Esc(TvToStr(tVals.GetValueOrDefault("Name")))},\"label\":{MiniJson.Esc(label)},\"clubName\":{MiniJson.Esc(clubName)},\"playerCount\":{MiniJson.Num(pc)}}}";
                                }
                                catch { }
                                if (Interlocked.Decrement(ref pending) == 0) finish();
                            });
                        }

                        void finish()
                        {
                            lock (entriesLock)
                                foreach (var r in rows) if (r != null) entries.Add(r);
                            next();
                        }
                    });
                };

                Action emit = () =>
                {
                    lock (entriesLock)
                        onDone($"{{\"ok\":true,\"teams\":[{string.Join(",", entries)}]}}");
                };

                listClubTeams(_cachedClubRef, "club", () =>
                {
                    if (_cachedMgrRef == null) { emit(); return; }
                    BindObjProps(_cachedMgrRef, new List<string> { "ManagedNationalTeam" }, 500, false, (mVals, _) =>
                    {
                        var nt = AsLiveRef(mVals.GetValueOrDefault("ManagedNationalTeam"));
                        if (nt == null) { emit(); return; }
                        BindObjProps(nt, new List<string> { "Club", "Name" }, 500, false, (nVals, __) =>
                        {
                            var ntClub = AsLiveRef(nVals.GetValueOrDefault("Club"));
                            if (ntClub != null) { listClubTeams(ntClub, "nation", emit); return; }
                            lock (entriesLock)
                                entries.Add($"{{\"scope\":\"nation\",\"index\":0,\"name\":{MiniJson.Esc(TvToStr(nVals.GetValueOrDefault("Name")))},\"label\":\"ĐTQG\",\"clubName\":\"\",\"playerCount\":0}}");
                            emit();
                        });
                    });
                });
            });
        }
    }
    /// <summary>Reads FM27's team cohesion (0–100) from the MatchCohesionFeedback DynamicReference.</summary>
    internal static class TeamCohesionHelper
    {
        /// <summary>FourCC 'A1kQ': current cohesion value inside MatchCohesionFeedback.</summary>
        internal const uint CohesionValueKey = 0x41316B51;
        /// <summary>FourCC 'A1kV': alternate cohesion value key (same value in FM27 builds seen so far).</summary>
        internal const uint CohesionValueAltKey = 0x41316B56;

        internal static int? NormalizePct(double? raw)
        {
            if (!raw.HasValue || double.IsNaN(raw.Value) || raw.Value < 0) return null;
            double v = raw.Value;
            if (v > 100 && v <= 10000) v /= 100.0;
            if (v > 100) return null;
            return (int)Math.Round(v, MidpointRounding.AwayFromZero);
        }

        internal static int? ReadCohesionPct(TypedValue tv)
        {
            try
            {
                var dyn = tv?.Get()?.TryCast<DynamicReference>();
                if (dyn != null)
                {
                    foreach (uint key in new[] { CohesionValueKey, CohesionValueAltKey })
                    {
                        if (!dyn.TryGetValue(key, out var v) || v == null) continue;
                        double? num = ReadNumber(v);
                        var pct = NormalizePct(num);
                        if (pct.HasValue) return pct;
                    }
                    return null;
                }
                return NormalizePct(ReadNumber(tv));
            }
            catch { return null; }
        }

        private static double? ReadNumber(TypedValue v)
        {
            if (v == null || v.IsNull) return null;
            try
            {
                var ntv = v.TryCast<NumericTypedValue>();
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
                            return dn.GetDouble();
                    }
                }
            }
            catch { }
            try
            {
                if (double.TryParse(v.AsString(), NumberStyles.Float, CultureInfo.InvariantCulture, out double d)) return d;
            }
            catch { }
            return null;
        }
    }
}
