using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        // ==================== /api/club/finances (v6.0 Finance Radar, Wage Pyramid & Clauses) ====================
        private const int MaxFinanceRosterPlayers = 60;
        private const int MaxFinanceSponsors = 32;
        private const int MaxFinanceClauses = 64;

        private static readonly string[] FinanceClubProps = new[]
        {
            "Name", "UniqueId", "MainTeam", "Teams",
            "OverallBalance", "Balance", "BankBalance",
            "TransferBudget", "WageBudget", "RemainingWageBudget", "RemainingWageBudgetWithText",
            "TotalWages", "CurrentWageBill", "CurrentWageTotal", "WageTotal",
            "TransferRevenuePercentage", "TransferRevenuePercent",
            "NetDebt", "Debt", "LoanDebt",
            "SponsorshipIncome", "ClubSponsorshipIncomeList", "SponsorshipsData",
            "TotalSponsorshipIncomeThisSeason", "SponsorshipTotalValue", "SponsorshipValuePerSeason",
            "SummarySponsorsAmount", "SummaryNotableSponsor", "SponsorIncome",
            "Sponsors", "SponsorDeals",
            "TransferClausesAll", "TransferClausesIn", "TransferClausesOut",
            "TransferClauses", "ClubTransferClauses", "Clauses",
            "FfpStatus", "FfpProjection", "ProjectionBalance", "ProjectedBalance",
            "Reputation", "SugarDaddy"
        };

        private static readonly string[] FinancePlayerProps = new[]
        {
            "UniqueId", "FullName", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position",
            "PlayerCurrentAbility", "CurrentAbility",
            "PlayerPotentialAbility", "PotentialAbility",
            "ContextContractWeeklyWage", "WeeklyWage", "Wage",
            "ContractExpiryDate", "TransferValueRange", "FullContract",
            "PlayingTime", "AgreedPlayingTime", "SquadStatus", "PlayingTimeString"
        };

        private static readonly string[] FinanceContractProps = new[]
        {
            "EndDate", "EndDateShortText", "IsContractExpiringSoon",
            "AgreedPlayingTime", "PlayingTime", "SquadStatus", "WeeklyWage", "Wage"
        };

        private static readonly string[] FinanceSponsorProps = new[]
        {
            "Name", "SponsorName", "Title",
            "Category", "Type", "SponsorType",
            "AnnualAmount", "Amount", "Value", "YearlyValue", "PerSeason",
            "EndDate", "ExpiryDate", "EndDateShortText"
        };

        private static readonly string[] FinanceClauseProps = new[]
        {
            "Id", "UniqueId",
            "Player", "Person", "PlayerName", "Name",
            "OtherClub", "Club", "TargetClub", "SellingClub", "BuyingClub", "ClubName",
            "ClauseType", "Type", "Description", "ClauseDescription",
            "Percentage", "Percent", "SellOnPercentage",
            "Amount", "Fee", "Value",
            "BuyoutValue", "BuyoutPrice", "SellClauseValue",
            "Direction", "IsIncoming", "IsOwedToClub", "IsOutgoing",
            "ExpiryDate", "EndDate", "Notes", "Details"
        };

        private sealed class FinanceRosterItemData
        {
            public string RefKey = "";
            public long Uid;
            public string Name = "";
            public long Age;
            public string Position = "";
            public long Ca;
            public long Pa;
            public long WeeklyWage;
            public long AnnualWage;
            public string ContractExpiry = "";
            public int MonthsLeft = -1;
            public string ValueRange = "";
            public long EstimatedValueMax;
            public string PlayingTime = "";
            public string Tier = "rotation";
        }

        private sealed class FinanceSponsorItemData
        {
            public string Name = "";
            public string Category = "";
            public long AnnualAmount;
            public string EndDate = "";
        }

        private sealed class FinanceClauseItemData
        {
            public string Id = "";
            public string PlayerName = "";
            public string PlayerRefKey = "";
            public string OtherClub = "";
            public string ClauseType = "";
            public double Percentage;
            public long Amount;
            public long BuyoutValue;
            public string Direction = "incoming";
            public string ExpiryDate = "";
            public string Notes = "";
        }

        private void HandleFinances(string clubRefKey, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> safeDone = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                {
                    try { onDone?.Invoke(json); } catch { }
                }
            };

            try
            {
                if (!EnsureSubsystems(out var err))
                {
                    safeDone(BuildFinanceErrorJson(err ?? "Subsystems not ready", ""));
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        EnsureGameDateIsoThen(gameDate =>
                        {
                            try
                            {
                                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                                {
                                    try
                                    {
                                        if (clubRef == null)
                                        {
                                            safeDone(BuildFinanceErrorJson(rErr ?? "No active club found", gameDate ?? ""));
                                            return;
                                        }

                                        CaptureSaveGuid(clubRef);
                                        bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                                        var clubProps = new List<string>(FinanceClubProps);

                                        BindObjPropsWithContext(clubRef, clubProps, 650, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                                        {
                                            try
                                            {
                                                ProcessClubFinances(clubRef, isManagedClub, gameDate ?? "", cVals, safeDone);
                                            }
                                            catch (Exception ex)
                                            {
                                                Plugin.WriteLog($"HandleFinances process error: {ex.Message}");
                                                safeDone(BuildFinanceErrorJson(ex.Message, gameDate ?? ""));
                                            }
                                        });
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleFinances resolve callback error: {ex.Message}");
                                        safeDone(BuildFinanceErrorJson(ex.Message, gameDate ?? ""));
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleFinances date callback error: {ex.Message}");
                                safeDone(BuildFinanceErrorJson(ex.Message, gameDate ?? ""));
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances context callback error: {ex.Message}");
                        safeDone(BuildFinanceErrorJson(ex.Message, ""));
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances error: {ex.Message}");
                safeDone(BuildFinanceErrorJson(ex.Message, ""));
            }
        }

        private void ProcessClubFinances(
            InteropReference clubRef,
            bool isManagedClub,
            string gameDate,
            Dictionary<string, TypedValue> cVals,
            Action<string> safeDone)
        {
            string clubName = TvToStrOrDyn(cVals.GetValueOrDefault("Name"));
            long reputation = TvToLongOrDyn(cVals.GetValueOrDefault("Reputation")) ?? 0;
            string sugarDaddy = TvToStrOrDyn(cVals.GetValueOrDefault("SugarDaddy"));

            long balance = FinFirstSignedMoney(cVals, "OverallBalance", "Balance", "BankBalance");
            long transferBudget = FinFirstSignedMoney(cVals, "TransferBudget");
            long wageBudget = FinFirstSignedMoney(cVals, "WageBudget");
            long clubWeeklyWages = FinFirstSignedMoney(cVals, "CurrentWageBill", "TotalWages", "CurrentWageTotal", "WageTotal");

            bool hasRemainingWage = FinTryFirstSignedMoney(
                cVals,
                out long wageBudgetRemaining,
                "RemainingWageBudget",
                "RemainingWageBudgetWithText");

            long transferRevenuePct = FinFirstLong(cVals, "TransferRevenuePercentage", "TransferRevenuePercent");
            if (transferRevenuePct < 0) transferRevenuePct = 0;
            if (transferRevenuePct > 100) transferRevenuePct = 100;

            long netDebt = FinFirstSignedMoney(cVals, "NetDebt", "Debt", "LoanDebt");
            string ffpStatus = TvToStrOrDyn(cVals.GetValueOrDefault("FfpStatus"));
            long ffpMargin = FinFirstSignedMoney(cVals, "FfpProjection");
            bool hasProjectedBalance = FinTryFirstSignedMoney(cVals, out long projectedBalance, "ProjectionBalance", "ProjectedBalance");
            if (!hasProjectedBalance) projectedBalance = balance;

            // Resolve MainTeam for wage roster
            InteropReference teamRef = null;
            try
            {
                teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                if (teamRef == null)
                {
                    var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (teams != null && teams.Count > 0)
                        teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                }
            }
            catch { }
            if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

            // Locate sponsor & clause collections (exact FM27 SI.Bindable names first)
            var sponsorListTv = FinFirstNonNullTv(
                cVals,
                "ClubSponsorshipIncomeList",
                "SponsorshipsData",
                "Sponsors",
                "SponsorDeals",
                "SponsorshipIncome");
            var clauseListTv = FinFirstNonNullTv(
                cVals,
                "TransferClausesAll",
                "TransferClausesIn",
                "TransferClausesOut",
                "TransferClauses",
                "ClubTransferClauses",
                "Clauses");
            long scalarSponsorshipIncome = 0;
            FinTryFirstSignedMoney(
                cVals,
                out scalarSponsorshipIncome,
                "TotalSponsorshipIncomeThisSeason",
                "SponsorshipValuePerSeason",
                "SummarySponsorsAmount",
                "SponsorshipTotalValue",
                "SponsorshipIncome",
                "SponsorIncome");

            List<FinanceSponsorItemData> sponsorsResult = new List<FinanceSponsorItemData>();
            List<FinanceClauseItemData> clausesResult = new List<FinanceClauseItemData>();
            List<FinanceRosterItemData> rosterResult = new List<FinanceRosterItemData>();

            int pendingBranches = 3;
            Action onBranchDone = () =>
            {
                if (Interlocked.Decrement(ref pendingBranches) == 0)
                {
                    try
                    {
                        if (sponsorsResult.Count == 0 && scalarSponsorshipIncome > 0)
                        {
                            sponsorsResult.Add(new FinanceSponsorItemData
                            {
                                Name = "Tổng thu tài trợ CLB",
                                Category = "Tài trợ",
                                AnnualAmount = scalarSponsorshipIncome,
                                EndDate = ""
                            });
                        }

                        long rosterWeeklySum = 0;
                        for (int i = 0; i < rosterResult.Count; i++)
                            rosterWeeklySum += rosterResult[i].WeeklyWage;

                        long weeklyWageBill = clubWeeklyWages > 0 ? clubWeeklyWages : rosterWeeklySum;
                        long annualWageBill = weeklyWageBill * 52L;
                        long finalWageRemaining = hasRemainingWage
                            ? wageBudgetRemaining
                            : (wageBudget > 0 ? wageBudget - weeklyWageBill : 0);

                        AssignFinanceWageTiers(rosterResult);
                        rosterResult.Sort((a, b) =>
                        {
                            int cmp = b.WeeklyWage.CompareTo(a.WeeklyWage);
                            if (cmp != 0) return cmp;
                            return b.Ca.CompareTo(a.Ca);
                        });

                        string json = BuildFinanceSuccessJson(
                            clubName,
                            gameDate,
                            balance,
                            transferBudget,
                            wageBudget,
                            weeklyWageBill,
                            annualWageBill,
                            finalWageRemaining,
                            transferRevenuePct,
                            netDebt,
                            ffpStatus,
                            ffpMargin,
                            projectedBalance,
                            reputation,
                            sugarDaddy,
                            sponsorsResult,
                            clausesResult,
                            rosterResult);

                        safeDone(json);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances finalize error: {ex.Message}");
                        safeDone(BuildFinanceErrorJson(ex.Message, gameDate));
                    }
                }
            };

            // Branch 1: Sponsors
            ExtractSponsorsAsync(sponsorListTv, clubRef, teamRef, sponsors =>
            {
                if (sponsors != null) sponsorsResult = sponsors;
                onBranchDone();
            });

            // Branch 2: Transfer Clauses
            ExtractClausesAsync(clauseListTv, clubRef, teamRef, clauses =>
            {
                if (clauses != null) clausesResult = clauses;
                onBranchDone();
            });

            // Branch 3: Main Team Wage Roster
            ExtractWageRosterAsync(teamRef, clubRef, gameDate, roster =>
            {
                if (roster != null) rosterResult = roster;
                onBranchDone();
            });
        }

        private void ExtractSponsorsAsync(
            TypedValue listTv,
            InteropReference clubRef,
            InteropReference teamRef,
            Action<List<FinanceSponsorItemData>> onDone)
        {
            var output = new List<FinanceSponsorItemData>();
            try
            {
                Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                if (listTv != null && !listTv.IsNull)
                {
                    try { list = listTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                }

                if (list == null || list.Count == 0)
                {
                    onDone(output);
                    return;
                }

                int count = list.Count > MaxFinanceSponsors ? MaxFinanceSponsors : list.Count;
                var slots = new FinanceSponsorItemData[count];
                int rem = count;
                var sProps = new List<string>(FinanceSponsorProps);

                Action finishOne = () =>
                {
                    if (Interlocked.Decrement(ref rem) == 0)
                    {
                        for (int k = 0; k < slots.Length; k++)
                        {
                            if (slots[k] != null) output.Add(slots[k]);
                        }
                        onDone(output);
                    }
                };

                for (int i = 0; i < count; i++)
                {
                    int idx = i;
                    TypedValue elem = null;
                    try { elem = list[i]; } catch { }

                    if (elem == null || elem.IsNull)
                    {
                        finishOne();
                        continue;
                    }

                    DynamicReference dynRef = null;
                    InteropReference iref = null;
                    try { dynRef = elem.Get()?.TryCast<DynamicReference>(); } catch { }
                    if (dynRef == null)
                    {
                        try { iref = elem.Get()?.TryCast<InteropReference>(); } catch { }
                    }

                    if (dynRef != null)
                    {
                        try
                        {
                            var item = ParseSponsorFromDyn(dynRef);
                            if (item != null) slots[idx] = item;
                        }
                        catch { }
                        finishOne();
                    }
                    else if (iref != null)
                    {
                        BindObjPropsWithContext(iref, sProps, 280, false, _cachedMgrRef, teamRef, clubRef, (sv, _) =>
                        {
                            try
                            {
                                var item = ParseSponsorFromDict(sv);
                                if (item != null) slots[idx] = item;
                            }
                            catch { }
                            finishOne();
                        });
                    }
                    else
                    {
                        string raw = TvToStr(elem);
                        if (!string.IsNullOrWhiteSpace(raw))
                        {
                            long amt = ClubAuditHelper.ParseMoneyValue(raw);
                            slots[idx] = new FinanceSponsorItemData
                            {
                                Name = raw,
                                Category = "Tài trợ",
                                AnnualAmount = amt,
                                EndDate = ""
                            };
                        }
                        finishOne();
                    }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances sponsors error: {ex.Message}");
                onDone(output);
            }
        }

        private void ExtractClausesAsync(
            TypedValue listTv,
            InteropReference clubRef,
            InteropReference teamRef,
            Action<List<FinanceClauseItemData>> onDone)
        {
            var output = new List<FinanceClauseItemData>();
            try
            {
                Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                if (listTv != null && !listTv.IsNull)
                {
                    try { list = listTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                }

                if (list == null || list.Count == 0)
                {
                    onDone(output);
                    return;
                }

                int count = list.Count > MaxFinanceClauses ? MaxFinanceClauses : list.Count;
                var slots = new FinanceClauseItemData[count];
                int rem = count;
                var clProps = new List<string>(FinanceClauseProps);

                Action finishOne = () =>
                {
                    if (Interlocked.Decrement(ref rem) == 0)
                    {
                        for (int k = 0; k < slots.Length; k++)
                        {
                            if (slots[k] != null) output.Add(slots[k]);
                        }
                        onDone(output);
                    }
                };

                for (int i = 0; i < count; i++)
                {
                    int idx = i;
                    TypedValue elem = null;
                    try { elem = list[i]; } catch { }

                    if (elem == null || elem.IsNull)
                    {
                        finishOne();
                        continue;
                    }

                    DynamicReference dynRef = null;
                    InteropReference iref = null;
                    try { dynRef = elem.Get()?.TryCast<DynamicReference>(); } catch { }
                    if (dynRef == null)
                    {
                        try { iref = elem.Get()?.TryCast<InteropReference>(); } catch { }
                    }

                    if (dynRef != null)
                    {
                        try
                        {
                            var item = ParseClauseFromDyn(dynRef, idx);
                            if (item != null) slots[idx] = item;
                        }
                        catch { }
                        finishOne();
                    }
                    else if (iref != null)
                    {
                        BindObjPropsWithContext(iref, clProps, 300, false, _cachedMgrRef, teamRef, clubRef, (cv, _) =>
                        {
                            try
                            {
                                var item = ParseClauseFromDict(cv, idx);
                                if (item != null) slots[idx] = item;
                            }
                            catch { }
                            finishOne();
                        });
                    }
                    else
                    {
                        finishOne();
                    }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances clauses error: {ex.Message}");
                onDone(output);
            }
        }

        private void ExtractWageRosterAsync(
            InteropReference teamRef,
            InteropReference clubRef,
            string gameDate,
            Action<List<FinanceRosterItemData>> onDone)
        {
            var output = new List<FinanceRosterItemData>();
            if (teamRef == null)
            {
                onDone(output);
                return;
            }

            try
            {
                BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, teamRef, clubRef, (tVals, _) =>
                {
                    try
                    {
                        var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        int rawCount = list != null ? list.Count : 0;
                        int count = rawCount > MaxFinanceRosterPlayers ? MaxFinanceRosterPlayers : rawCount;
                        if (count <= 0)
                        {
                            onDone(output);
                            return;
                        }

                        var slots = new FinanceRosterItemData[count];
                        int rem = count;
                        var pProps = new List<string>(FinancePlayerProps);
                        var cProps = new List<string>(FinanceContractProps);

                        Action finishPlayer = () =>
                        {
                            if (Interlocked.Decrement(ref rem) == 0)
                            {
                                for (int k = 0; k < slots.Length; k++)
                                {
                                    if (slots[k] != null) output.Add(slots[k]);
                                }
                                onDone(output);
                            }
                        };

                        for (int i = 0; i < count; i++)
                        {
                            int idx = i;
                            InteropReference pref = null;
                            try { pref = list[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                            if (pref == null)
                            {
                                finishPlayer();
                                continue;
                            }

                            CaptureSaveGuid(pref);

                            BindObjPropsWithContext(pref, pProps, 520, false, _cachedMgrRef, teamRef, clubRef, (vals, __) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"fin_{MiniJson.Num(idx)}");
                                    CacheEntity(refKey, pref);
                                    if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                    string name = FinFirstStr(vals, "FullName", "Name", "NameSortOrder");
                                    long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                    string pos = FinFirstStr(vals, "PositionCombinedString", "NaturalPositionShortString", "Position");

                                    long ca = FinFirstLong(vals, "PlayerCurrentAbility", "CurrentAbility");
                                    long pa = FinFirstLong(vals, "PlayerPotentialAbility", "PotentialAbility");
                                    long weeklyWage = FinFirstPositiveMoney(vals, "ContextContractWeeklyWage", "WeeklyWage", "Wage");

                                    var tvrTv = vals.GetValueOrDefault("TransferValueRange");
                                    string valueRange = TvToTransferValueRange(tvrTv);
                                    long estValueMax = TvToTransferValueMax(tvrTv, valueRange);

                                    string directExpiry = FinNormalizeDateString(FormatDateOrStr(vals.GetValueOrDefault("ContractExpiryDate")));
                                    string playingTime = FinFirstStr(vals, "PlayingTimeString", "AgreedPlayingTime", "PlayingTime", "SquadStatus");

                                    InteropReference contractRef = null;
                                    try { contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>(); } catch { }

                                    Action<string, int, long, string> emitPlayer = (expiry, monthsLeft, resolvedWage, resolvedPt) =>
                                    {
                                        long finalWage = resolvedWage > 0 ? resolvedWage : weeklyWage;
                                        slots[idx] = new FinanceRosterItemData
                                        {
                                            RefKey = refKey,
                                            Uid = uid,
                                            Name = name,
                                            Age = age,
                                            Position = pos,
                                            Ca = ca,
                                            Pa = pa,
                                            WeeklyWage = finalWage,
                                            AnnualWage = finalWage * 52L,
                                            ContractExpiry = expiry ?? "",
                                            MonthsLeft = monthsLeft,
                                            ValueRange = valueRange ?? "",
                                            EstimatedValueMax = estValueMax,
                                            PlayingTime = resolvedPt ?? ""
                                        };
                                        finishPlayer();
                                    };

                                    if (contractRef != null)
                                    {
                                        BindObjPropsWithContext(contractRef, cProps, 260, false, _cachedMgrRef, teamRef, clubRef, (cv, ___) =>
                                        {
                                            string expiry = directExpiry;
                                            int monthsLeft = -1;
                                            long contractWage = weeklyWage;
                                            string pt = playingTime;

                                            try
                                            {
                                                string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                                string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                                string parsed = FinNormalizeDateString(endRaw);
                                                if (string.IsNullOrEmpty(parsed)) parsed = FinNormalizeDateString(shortText);
                                                if (!string.IsNullOrEmpty(parsed)) expiry = parsed;
                                                else if (string.IsNullOrEmpty(expiry)) expiry = !string.IsNullOrEmpty(shortText) ? shortText : endRaw;

                                                bool expSoon = TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                                monthsLeft = ClubAuditHelper.ComputeContractMonthsLeft(expiry, gameDate, expSoon);

                                                if (contractWage <= 0)
                                                    contractWage = FinFirstPositiveMoney(cv, "WeeklyWage", "Wage");

                                                if (string.IsNullOrEmpty(pt))
                                                    pt = FinFirstStr(cv, "AgreedPlayingTime", "PlayingTime", "SquadStatus");
                                            }
                                            catch { }

                                            emitPlayer(expiry, monthsLeft, contractWage, pt);
                                        });
                                    }
                                    else
                                    {
                                        int monthsLeft = ClubAuditHelper.ComputeContractMonthsLeft(directExpiry, gameDate, false);
                                        emitPlayer(directExpiry, monthsLeft, weeklyWage, playingTime);
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"HandleFinances player[{idx}] error: {ex.Message}");
                                    finishPlayer();
                                }
                            });
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances roster error: {ex.Message}");
                        onDone(output);
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances team bind error: {ex.Message}");
                onDone(output);
            }
        }

        private FinanceSponsorItemData ParseSponsorFromDyn(DynamicReference dyn)
        {
            string name = FinReadDynStr(dyn, "Name", "SponsorName", "Title");
            string category = FinReadDynStr(dyn, "Category", "Type", "SponsorType");
            long annual = FinReadDynPositiveMoney(dyn, "AnnualAmount", "Amount", "Value", "YearlyValue", "PerSeason");
            string endDate = FinReadDynDate(dyn, "EndDate", "ExpiryDate", "EndDateShortText");

            if (string.IsNullOrWhiteSpace(name) && annual <= 0) return null;
            return new FinanceSponsorItemData
            {
                Name = string.IsNullOrWhiteSpace(name) ? "Nhà tài trợ" : name,
                Category = string.IsNullOrWhiteSpace(category) ? "Tài trợ" : category,
                AnnualAmount = annual,
                EndDate = endDate
            };
        }

        private FinanceSponsorItemData ParseSponsorFromDict(Dictionary<string, TypedValue> d)
        {
            if (d == null) return null;
            string name = FinFirstStr(d, "Name", "SponsorName", "Title");
            string category = FinFirstStr(d, "Category", "Type", "SponsorType");
            long annual = FinFirstPositiveMoney(d, "AnnualAmount", "Amount", "Value", "YearlyValue", "PerSeason");
            string endDate = FinNormalizeDateString(FinFirstDate(d, "EndDate", "ExpiryDate", "EndDateShortText"));

            if (string.IsNullOrWhiteSpace(name) && annual <= 0) return null;
            return new FinanceSponsorItemData
            {
                Name = string.IsNullOrWhiteSpace(name) ? "Nhà tài trợ" : name,
                Category = string.IsNullOrWhiteSpace(category) ? "Tài trợ" : category,
                AnnualAmount = annual,
                EndDate = endDate
            };
        }

        private FinanceClauseItemData ParseClauseFromDyn(DynamicReference dyn, int idx)
        {
            string id = FinReadDynStr(dyn, "Id", "UniqueId");
            if (string.IsNullOrEmpty(id)) id = $"clause_{MiniJson.Num(idx)}";

            string playerName = FinReadDynStr(dyn, "PlayerName", "Player", "Person", "Name");
            string playerRefKey = FinExtractRefKeyFromDynProp(dyn, "Player", "Person");
            string otherClub = FinReadDynStr(dyn, "OtherClub", "Club", "TargetClub", "SellingClub", "BuyingClub", "ClubName");
            string clauseType = FinReadDynStr(dyn, "ClauseType", "Type", "Description", "ClauseDescription");
            double pct = FinReadDynDouble(dyn, "Percentage", "Percent", "SellOnPercentage");
            long amount = FinReadDynPositiveMoney(dyn, "Amount", "Fee", "Value");
            long buyout = FinReadDynPositiveMoney(dyn, "BuyoutValue", "BuyoutPrice", "SellClauseValue");
            string dirRaw = FinReadDynStr(dyn, "Direction");
            bool isOutgoing = FinReadDynBool(dyn, "IsOutgoing");
            bool isIncoming = FinReadDynBool(dyn, "IsIncoming") || FinReadDynBool(dyn, "IsOwedToClub");
            string expiryDate = FinReadDynDate(dyn, "ExpiryDate", "EndDate");
            string notes = FinReadDynStr(dyn, "Notes", "Details", "ClauseDescription");

            if (string.IsNullOrWhiteSpace(playerName) && string.IsNullOrWhiteSpace(clauseType) && amount <= 0 && pct <= 0 && buyout <= 0)
                return null;

            string direction = ResolveClauseDirection(dirRaw, isIncoming, isOutgoing, clauseType, notes);
            return new FinanceClauseItemData
            {
                Id = id,
                PlayerName = playerName,
                PlayerRefKey = playerRefKey,
                OtherClub = otherClub,
                ClauseType = string.IsNullOrWhiteSpace(clauseType) ? "Điều khoản chuyển nhượng" : clauseType,
                Percentage = pct,
                Amount = amount,
                BuyoutValue = buyout,
                Direction = direction,
                ExpiryDate = expiryDate,
                Notes = notes
            };
        }

        private FinanceClauseItemData ParseClauseFromDict(Dictionary<string, TypedValue> d, int idx)
        {
            if (d == null) return null;
            string id = FinFirstStr(d, "Id", "UniqueId");
            if (string.IsNullOrEmpty(id)) id = $"clause_{MiniJson.Num(idx)}";

            string playerName = FinFirstStr(d, "PlayerName", "Player", "Person", "Name");
            string playerRefKey = FinExtractRefKeyFromTv(FinFirstNonNullTv(d, "Player", "Person"));
            string otherClub = FinFirstStr(d, "OtherClub", "Club", "TargetClub", "SellingClub", "BuyingClub", "ClubName");
            string clauseType = FinFirstStr(d, "ClauseType", "Type", "Description", "ClauseDescription");
            double pct = FinFirstDouble(d, "Percentage", "Percent", "SellOnPercentage");
            long amount = FinFirstPositiveMoney(d, "Amount", "Fee", "Value");
            long buyout = FinFirstPositiveMoney(d, "BuyoutValue", "BuyoutPrice", "SellClauseValue");
            string dirRaw = FinFirstStr(d, "Direction");
            bool isOutgoing = TvToBool(d.GetValueOrDefault("IsOutgoing"));
            bool isIncoming = TvToBool(d.GetValueOrDefault("IsIncoming")) || TvToBool(d.GetValueOrDefault("IsOwedToClub"));
            string expiryDate = FinNormalizeDateString(FinFirstDate(d, "ExpiryDate", "EndDate"));
            string notes = FinFirstStr(d, "Notes", "Details", "ClauseDescription");

            if (string.IsNullOrWhiteSpace(playerName) && string.IsNullOrWhiteSpace(clauseType) && amount <= 0 && pct <= 0 && buyout <= 0)
                return null;

            string direction = ResolveClauseDirection(dirRaw, isIncoming, isOutgoing, clauseType, notes);
            return new FinanceClauseItemData
            {
                Id = id,
                PlayerName = playerName,
                PlayerRefKey = playerRefKey,
                OtherClub = otherClub,
                ClauseType = string.IsNullOrWhiteSpace(clauseType) ? "Điều khoản chuyển nhượng" : clauseType,
                Percentage = pct,
                Amount = amount,
                BuyoutValue = buyout,
                Direction = direction,
                ExpiryDate = expiryDate,
                Notes = notes
            };
        }

        private static string ResolveClauseDirection(
            string rawDirection,
            bool isIncoming,
            bool isOutgoing,
            string clauseType,
            string notes)
        {
            if (!string.IsNullOrWhiteSpace(rawDirection))
            {
                string low = rawDirection.Trim().ToLowerInvariant();
                if (low.Contains("out") || low.Contains("pay") || low.Contains("owed_by") || low.Contains("debit"))
                    return "outgoing";
                if (low.Contains("in") || low.Contains("recv") || low.Contains("owed_to") || low.Contains("credit"))
                    return "incoming";
            }
            if (isOutgoing && !isIncoming) return "outgoing";
            if (isIncoming && !isOutgoing) return "incoming";

            string combined = ((clauseType ?? "") + " " + (notes ?? "")).ToLowerInvariant();
            if (combined.Contains("payable") || combined.Contains("owed to selling") || combined.Contains("installment due"))
                return "outgoing";
            return "incoming";
        }

        private static void AssignFinanceWageTiers(List<FinanceRosterItemData> roster)
        {
            if (roster == null || roster.Count == 0) return;

            long maxWage = 0;
            for (int i = 0; i < roster.Count; i++)
            {
                if (roster[i].WeeklyWage > maxWage) maxWage = roster[i].WeeklyWage;
            }

            long superstarFloor = maxWage > 0 ? Math.Max((long)(maxWage * 0.62), Math.Min(maxWage, 140000L)) : 140000L;
            long coreFloor = maxWage > 0 ? Math.Max((long)(maxWage * 0.30), Math.Min(maxWage, 55000L)) : 55000L;
            long rotationFloor = maxWage > 0 ? Math.Max((long)(maxWage * 0.12), Math.Min(maxWage, 18000L)) : 18000L;

            for (int i = 0; i < roster.Count; i++)
            {
                var p = roster[i];
                string pt = (p.PlayingTime ?? "").ToLowerInvariant();

                if (p.WeeklyWage >= superstarFloor || (p.WeeklyWage >= coreFloor && (pt.Contains("star") || pt.Contains("key"))))
                    p.Tier = "superstar";
                else if (p.WeeklyWage >= coreFloor || pt.Contains("important") || pt.Contains("regular"))
                    p.Tier = "core";
                else if (p.WeeklyWage >= rotationFloor || pt.Contains("squad") || pt.Contains("impact"))
                    p.Tier = "rotation";
                else
                    p.Tier = "youth";
            }
        }

        private string FinExtractRefKeyFromDynProp(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        string rk = FinExtractRefKeyFromTv(inner);
                        if (!string.IsNullOrEmpty(rk)) return rk;
                    }
                }
                catch { }
            }
            return "";
        }

        private string FinExtractRefKeyFromTv(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var iref = tv.Get()?.TryCast<InteropReference>();
                if (iref != null)
                {
                    int dbIdx = ExtractCategoryDbIndex(iref, EntityCategory.Person);
                    if (dbIdx >= 0)
                    {
                        string rk = RefKeyHelper.BuildRefKey(EntityCategory.Person, 0, dbIdx, null);
                        if (!string.IsNullOrEmpty(rk))
                        {
                            CacheEntity(rk, iref);
                            return rk;
                        }
                    }
                }
            }
            catch { }
            return "";
        }

        private string FinReadDynStr(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        string s = TvToStrOrDyn(inner);
                        if (!string.IsNullOrWhiteSpace(s)) return s;
                    }
                }
                catch { }
            }
            return "";
        }

        private long FinReadDynPositiveMoney(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return 0;
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        long v = TvToMoneyLong(inner);
                        if (v > 0) return v;
                    }
                }
                catch { }
            }
            return 0;
        }

        private double FinReadDynDouble(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return 0.0;
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        double v = FinTvToDoubleSafe(inner);
                        if (v > 0.0) return v;
                    }
                }
                catch { }
            }
            return 0.0;
        }

        private bool FinReadDynBool(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return false;
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        if (TvToBool(inner)) return true;
                    }
                }
                catch { }
            }
            return false;
        }

        private string FinReadDynDate(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        string raw = FormatDateOrStr(inner);
                        string norm = FinNormalizeDateString(raw);
                        if (!string.IsNullOrEmpty(norm)) return norm;
                        if (!string.IsNullOrWhiteSpace(raw)) return raw;
                    }
                }
                catch { }
            }
            return "";
        }

        private static TypedValue FinFirstNonNullTv(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return null;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull) return tv;
            }
            return null;
        }

        private string FinFirstStr(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    string s = TvToStrOrDyn(tv);
                    if (!string.IsNullOrWhiteSpace(s)) return s;
                }
            }
            return "";
        }

        private static string FinFirstDate(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    string s = FormatDateOrStr(tv);
                    if (!string.IsNullOrWhiteSpace(s)) return s;
                }
            }
            return "";
        }

        private long FinFirstLong(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return 0;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    var lv = TvToLongOrDyn(tv);
                    if (lv.HasValue) return lv.Value;
                }
            }
            return 0;
        }

        private long FinFirstPositiveMoney(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return 0;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    long v = TvToMoneyLong(tv);
                    if (v > 0) return v;
                }
            }
            return 0;
        }

        private long FinFirstSignedMoney(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            return FinTryFirstSignedMoney(dict, out long val, keys) ? val : 0;
        }

        private bool FinTryFirstSignedMoney(Dictionary<string, TypedValue> dict, out long value, params string[] keys)
        {
            value = 0;
            if (dict == null || keys == null) return false;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull && FinTryTvToSignedMoney(tv, out long parsed))
                {
                    value = parsed;
                    return true;
                }
            }
            return false;
        }

        private bool FinTryTvToSignedMoney(TypedValue tv, out long value)
        {
            value = 0;
            if (tv == null || tv.IsNull) return false;

            var direct = TvToLongOrDyn(tv);
            if (direct.HasValue)
            {
                value = direct.Value;
                return true;
            }

            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var innerKeys = new[] { "SortValue", "PropertyValue", "Value", "DisplayValue" };
                    for (int i = 0; i < innerKeys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(innerKeys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var lv = TvToLong(inner);
                            if (lv.HasValue)
                            {
                                value = lv.Value;
                                return true;
                            }
                            if (FinTryParseSignedMoneyText(TvToStr(inner), out long parsedInner))
                            {
                                value = parsedInner;
                                return true;
                            }
                        }
                    }
                    return false;
                }
            }
            catch { }

            return FinTryParseSignedMoneyText(TvToStr(tv), out value);
        }

        private static bool FinTryParseSignedMoneyText(string raw, out long value)
        {
            value = 0;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string s = DynamicValueHelper.SanitizeText(raw).Trim();
            if (string.IsNullOrEmpty(s)) return false;

            bool negative = s.IndexOf('-') >= 0 || s.IndexOf('\u2212') >= 0
                || (s.StartsWith("(", StringComparison.Ordinal) && s.EndsWith(")", StringComparison.Ordinal));
            string cleaned = s.Replace("-", "").Replace("\u2212", "").Replace("(", "").Replace(")", "").Trim();

            long mag = ClubAuditHelper.ParseMoneyValue(cleaned);
            if (mag > 0)
            {
                value = negative ? -mag : mag;
                return true;
            }

            // Explicit zero check (e.g., "£0", "0")
            bool hasDigit = false;
            bool hasNonZero = false;
            for (int i = 0; i < cleaned.Length; i++)
            {
                char c = cleaned[i];
                if (c >= '0' && c <= '9')
                {
                    hasDigit = true;
                    if (c != '0') hasNonZero = true;
                }
            }
            if (hasDigit && !hasNonZero)
            {
                value = 0;
                return true;
            }
            return false;
        }

        private double FinFirstDouble(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return 0.0;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    double v = FinTvToDoubleSafe(tv);
                    if (v > 0.0) return v;
                }
            }
            return 0.0;
        }

        private double FinTvToDoubleSafe(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return 0.0;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.FloatingPoint:
                        {
                            double dv = dn.GetDouble();
                            return (!double.IsNaN(dv) && !double.IsInfinity(dv)) ? dv : 0.0;
                        }
                        case DynamicNumber.NumberKind.SignedWhole:
                            return (double)dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return (double)dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate);
                    }
                }
            }
            catch { }

            string s = TvToStrOrDyn(tv);
            if (string.IsNullOrWhiteSpace(s)) return 0.0;
            s = s.Replace("%", "").Trim();
            if (double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double parsed)
                && !double.IsNaN(parsed) && !double.IsInfinity(parsed))
            {
                return parsed;
            }
            return 0.0;
        }

        private static string FinNormalizeDateString(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            if (GameDateFormatHelper.TryParseToIsoDate(raw, out string iso))
                return iso;
            return "";
        }

        private static string BuildFinanceErrorJson(string error, string gameDate)
        {
            return $"{{\"ok\":false,\"error\":{MiniJson.Esc(error ?? "Unknown error")},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"summary\":{{\"balance\":0,\"transferBudget\":0,\"wageBudget\":0,\"weeklyWageBill\":0,\"annualWageBill\":0,\"wageBudgetRemaining\":0,\"transferRevenuePct\":0,\"netDebt\":0,\"ffpStatus\":\"\",\"ffpMargin\":0,\"projectedBalance\":0}},\"sponsors\":[],\"clauses\":[],\"wageRoster\":[]}}";
        }

        private static string BuildFinanceSuccessJson(
            string clubName,
            string gameDate,
            long balance,
            long transferBudget,
            long wageBudget,
            long weeklyWageBill,
            long annualWageBill,
            long wageBudgetRemaining,
            long transferRevenuePct,
            long netDebt,
            string ffpStatus,
            long ffpMargin,
            long projectedBalance,
            long reputation,
            string sugarDaddy,
            List<FinanceSponsorItemData> sponsors,
            List<FinanceClauseItemData> clauses,
            List<FinanceRosterItemData> wageRoster)
        {
            var sb = new StringBuilder(4096);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},");

            sb.Append("\"summary\":{");
            sb.Append($"\"balance\":{MiniJson.Num(balance)},");
            sb.Append($"\"transferBudget\":{MiniJson.Num(transferBudget)},");
            sb.Append($"\"wageBudget\":{MiniJson.Num(wageBudget)},");
            sb.Append($"\"weeklyWageBill\":{MiniJson.Num(weeklyWageBill)},");
            sb.Append($"\"annualWageBill\":{MiniJson.Num(annualWageBill)},");
            sb.Append($"\"wageBudgetRemaining\":{MiniJson.Num(wageBudgetRemaining)},");
            sb.Append($"\"transferRevenuePct\":{MiniJson.Num(transferRevenuePct)},");
            sb.Append($"\"netDebt\":{MiniJson.Num(netDebt)},");
            sb.Append($"\"ffpStatus\":{MiniJson.Esc(ffpStatus ?? "")},");
            sb.Append($"\"ffpMargin\":{MiniJson.Num(ffpMargin)},");
            sb.Append($"\"projectedBalance\":{MiniJson.Num(projectedBalance)},");
            sb.Append($"\"reputation\":{MiniJson.Num(reputation)},");
            sb.Append($"\"sugarDaddy\":{MiniJson.Esc(sugarDaddy ?? "")}");
            sb.Append("},");

            sb.Append("\"sponsors\":[");
            for (int i = 0; i < sponsors.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var s = sponsors[i];
                sb.Append("{");
                sb.Append($"\"name\":{MiniJson.Esc(s.Name ?? "")},");
                sb.Append($"\"category\":{MiniJson.Esc(s.Category ?? "")},");
                sb.Append($"\"annualAmount\":{MiniJson.Num(s.AnnualAmount)},");
                sb.Append($"\"endDate\":{MiniJson.Esc(s.EndDate ?? "")}");
                sb.Append("}");
            }
            sb.Append("],");

            sb.Append("\"clauses\":[");
            for (int i = 0; i < clauses.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var c = clauses[i];
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(c.Id ?? "")},");
                sb.Append($"\"playerName\":{MiniJson.Esc(c.PlayerName ?? "")},");
                sb.Append($"\"playerRefKey\":{MiniJson.Esc(c.PlayerRefKey ?? "")},");
                sb.Append($"\"otherClub\":{MiniJson.Esc(c.OtherClub ?? "")},");
                sb.Append($"\"clauseType\":{MiniJson.Esc(c.ClauseType ?? "")},");
                sb.Append($"\"percentage\":{MiniJson.Num(c.Percentage)},");
                sb.Append($"\"amount\":{MiniJson.Num(c.Amount)},");
                sb.Append($"\"buyoutValue\":{MiniJson.Num(c.BuyoutValue)},");
                sb.Append($"\"direction\":{MiniJson.Esc(c.Direction ?? "incoming")},");
                sb.Append($"\"expiryDate\":{MiniJson.Esc(c.ExpiryDate ?? "")},");
                sb.Append($"\"notes\":{MiniJson.Esc(c.Notes ?? "")}");
                sb.Append("}");
            }
            sb.Append("],");

            sb.Append("\"wageRoster\":[");
            for (int i = 0; i < wageRoster.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var p = wageRoster[i];
                sb.Append("{");
                sb.Append($"\"refKey\":{MiniJson.Esc(p.RefKey ?? "")},");
                sb.Append($"\"uid\":{MiniJson.Num(p.Uid)},");
                sb.Append($"\"name\":{MiniJson.Esc(p.Name ?? "")},");
                sb.Append($"\"age\":{MiniJson.Num(p.Age)},");
                sb.Append($"\"position\":{MiniJson.Esc(p.Position ?? "")},");
                sb.Append($"\"ca\":{MiniJson.Num(p.Ca)},");
                sb.Append($"\"pa\":{MiniJson.Num(p.Pa)},");
                sb.Append($"\"weeklyWage\":{MiniJson.Num(p.WeeklyWage)},");
                sb.Append($"\"annualWage\":{MiniJson.Num(p.AnnualWage)},");
                sb.Append($"\"contractExpiry\":{MiniJson.Esc(p.ContractExpiry ?? "")},");
                sb.Append($"\"monthsLeft\":{MiniJson.Num(p.MonthsLeft)},");
                sb.Append($"\"valueRange\":{MiniJson.Esc(p.ValueRange ?? "")},");
                sb.Append($"\"estimatedValueMax\":{MiniJson.Num(p.EstimatedValueMax)},");
                sb.Append($"\"tier\":{MiniJson.Esc(p.Tier ?? "rotation")},");
                sb.Append($"\"playingTime\":{MiniJson.Esc(p.PlayingTime ?? "")}");
                sb.Append("}");
            }
            sb.Append("]");

            sb.Append("}");
            return sb.ToString();
        }
    }
}
