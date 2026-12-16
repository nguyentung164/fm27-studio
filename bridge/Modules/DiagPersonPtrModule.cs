using System;

namespace FM27StudioBridge
{
    internal sealed partial class HybridRamEngine
    {
        /// <summary>Read-only: native PERSON* and ACTUAL_PERSON* for a person dbIndex (reverse-engineering aid).</summary>
        internal bool DiagTryGetPersonPtrs(int dbIndex, out IntPtr person, out IntPtr actualPerson, out string error)
        {
            person = IntPtr.Zero;
            actualPerson = IntPtr.Zero;
            error = "";
            if (!IsReady) { error = "ram_not_ready"; return false; }
            if (!TryResolvePerson(dbIndex, 0, out var resolved, out error)) return false;
            person = resolved.PersonPtr;
            TryResolveActualPersonSubObj(resolved, out actualPerson, out _);
            return true;
        }
    }

    internal sealed partial class BridgeController
    {
        /// <summary>GET /api/diag/person-ptr?dbIndex=14340</summary>
        private void HandleDiagPersonPtr(string dbIndexText, Action<string> onDone)
        {
            if (!int.TryParse(dbIndexText, out int idx)) { onDone("{\"ok\":false,\"error\":\"dbIndex required\"}"); return; }
            if (!_ramEngine.DiagTryGetPersonPtrs(idx, out IntPtr p, out IntPtr ap, out string err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                return;
            }
            onDone($"{{\"ok\":true,\"dbIndex\":{idx},\"person\":\"0x{p.ToInt64():X}\",\"actualPerson\":\"0x{ap.ToInt64():X}\"}}");
        }
    }
}
