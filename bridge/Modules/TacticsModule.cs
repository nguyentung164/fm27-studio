using System;
using System.Collections.Generic;
using System.Diagnostics;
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
            "FormationName", "TacticalStyle", "Mentality", "Name", "Players"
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
            "SuspensionsCount", "Suspensions", "SquadNumber", "PreferredSquadNumber", "ShirtNumber"
        };

        private static readonly string[] TacticsPlayerLiteMetaProps = new[]
        {
            "FullName", "Name", "NameSortOrder", "UniqueId", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position", "Positions",
            "IsGoalkeeper",
            "IsInjured", "CurrentInjury", "InjuryDescription",
            "SuspensionsCount", "Suspensions", "SquadNumber", "PreferredSquadNumber", "ShirtNumber"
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
            string pos = FirstNonEmpty(
                TvToStr(vals.GetValueOrDefault("PositionCombinedString")),
                TvToStr(vals.GetValueOrDefault("NaturalPositionShortString")),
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

            long suspensions = TvToLong(vals.GetValueOrDefault("SuspensionsCount"))
                ?? TvToLong(vals.GetValueOrDefault("Suspensions")) ?? 0;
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
            sb.Append("\"positions\":[");
            for (int p = 0; p < posTokens.Count; p++)
            {
                if (p > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(posTokens[p]));
            }
            sb.Append("],");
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
        private void HandleTactics(string clubRefKey, Action<string> onDone)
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

                                        var teamProps = new List<string>(TacticsTeamProps);
                                        BindObjPropsWithContext(teamRef, teamProps, 550, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                                        {
                                            try
                                            {
                                                string tacticName = "";
                                                string formation = FirstNonEmpty(TvToStrOrDyn(tVals.GetValueOrDefault("FormationName")));
                                                string tacticalStyle = FirstNonEmpty(TvToStrOrDyn(tVals.GetValueOrDefault("TacticalStyle")));
                                                string mentality = FirstNonEmpty(TvToStrOrDyn(tVals.GetValueOrDefault("Mentality")));
                                                long familiarity = 0;

                                                InteropReference tacticRef = TryExtractTacticRef(tVals);

                                                Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                                                try { list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }

                                                int rawCount = list != null ? list.Count : 0;
                                                int count = Math.Min(Math.Max(0, rawCount), MaxTacticsPlayers);

                                                var playerJsons = new string[count];
                                                int ramHits = 0;
                                                int totalPending = (tacticRef != null ? 1 : 0) + count;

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
                                                    sb.Append("\"players\":[");
                                                    for (int k = 0; k < valid.Count; k++)
                                                    {
                                                        if (k > 0) sb.Append(",");
                                                        sb.Append(valid[k]);
                                                    }
                                                    sb.Append("]}");
                                                    safeDone(sb.ToString());
                                                };

                                                if (totalPending == 0)
                                                {
                                                    emitTactics();
                                                    return;
                                                }

                                                Action partDone = () =>
                                                {
                                                    if (Interlocked.Decrement(ref totalPending) == 0)
                                                    {
                                                        emitTactics();
                                                    }
                                                };

                                                if (tacticRef != null)
                                                {
                                                    try
                                                    {
                                                        var tacProps = new List<string>(TacticsObjProps);
                                                        BindObjPropsWithContext(tacticRef, tacProps, 400, false, _cachedMgrRef, teamRef, clubRef, (tacVals, ___) =>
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
                                                            finally { partDone(); }
                                                        });
                                                    }
                                                    catch
                                                    {
                                                        partDone();
                                                    }
                                                }

                                                bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
                                                var liteProps = useRamTurbo ? new List<string>(TacticsPlayerLiteMetaProps) : null;
                                                List<string> fullProps = useRamTurbo ? null : BuildTacticsPlayerPropList();

                                                for (int i = 0; i < count; i++)
                                                {
                                                    int idx = i;
                                                    InteropReference pref = null;
                                                    try { pref = list[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                                    if (pref == null)
                                                    {
                                                        partDone();
                                                        continue;
                                                    }

                                                    int itemDone = 0;
                                                    Action completeItem = () =>
                                                    {
                                                        if (Interlocked.Exchange(ref itemDone, 1) == 0)
                                                            partDone();
                                                    };

                                                    try
                                                    {
                                                        CaptureSaveGuid(pref);
                                                        if (useRamTurbo)
                                                        {
                                                            BindObjPropsWithContext(pref, liteProps, 650, false, _cachedMgrRef, teamRef, clubRef, (vals, ___) =>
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
                                                                        BindObjPropsWithContext(pref, fallbackProps, 650, false, _cachedMgrRef, teamRef, clubRef, (fVals, ____) =>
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
                                                            BindObjPropsWithContext(pref, fullProps, 650, false, _cachedMgrRef, teamRef, clubRef, (vals, ___) =>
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
                                                }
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
                });
            }
            catch (Exception ex)
            {
                safeDone(BuildTacticsErrorJson(ex.Message));
            }
        }
    }
}
