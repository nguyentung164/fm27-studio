using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct DiagMemBasicInfo
        {
            public IntPtr BaseAddress;
            public IntPtr AllocationBase;
            public uint AllocationProtect;
            public ushort PartitionId;
            public IntPtr RegionSize;
            public uint State;
            public uint Protect;
            public uint Type;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, IntPtr nSize, out IntPtr lpNumberOfBytesRead);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetCurrentProcess();

        /// <summary>Fault-safe copy: returns false instead of crashing when the page vanished meanwhile.</summary>
        private static bool SafeRead(long addr, byte[] buf, int len)
        {
            return ReadProcessMemory(GetCurrentProcess(), new IntPtr(addr), buf, (IntPtr)len, out IntPtr read) && read.ToInt64() == len;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr VirtualQuery(IntPtr lpAddress, out DiagMemBasicInfo lpBuffer, IntPtr dwLength);

        private static bool TryParseAddr(string text, out long value)
        {
            value = 0;
            text = (text ?? "").Trim();
            if (text.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
                return long.TryParse(text.Substring(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out value);
            return long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out value);
        }

        private static bool DiagReadable(long addr, int len)
        {
            long end = addr + len;
            long cur = addr;
            while (cur < end)
            {
                if (VirtualQuery(new IntPtr(cur), out var mbi, (IntPtr)Marshal.SizeOf<DiagMemBasicInfo>()) == IntPtr.Zero) return false;
                const uint okMask = 0x02 | 0x04 | 0x08 | 0x20 | 0x40 | 0x80; // R, RW, WC, XR, XRW, XWC
                if (mbi.State != 0x1000 || (mbi.Protect & okMask) == 0 || (mbi.Protect & 0x100) != 0) return false;
                cur = mbi.BaseAddress.ToInt64() + mbi.RegionSize.ToInt64();
            }
            return true;
        }

        /// <summary>
        /// Read-only raw memory dump for reverse engineering.
        /// GET /api/diag/mem?addr=0x...&amp;len=256   (addr may be "base+0x..." for game_plugin.dll)
        /// </summary>
        private void HandleDiagMem(string addrText, string lenText, Action<string> onDone)
        {
            if (!Win32RamAccessor.Supported) { onDone("{\"ok\":false,\"error\":\"ram_requires_windows_x64\"}"); return; }
            IntPtr modBase = Win32RamAccessor.GetModuleHandleW("game_plugin.dll");
            string a = (addrText ?? "").Trim();
            long addr;
            if (a.StartsWith("base+", StringComparison.OrdinalIgnoreCase))
            {
                if (!TryParseAddr(a.Substring(5), out long off)) { onDone("{\"ok\":false,\"error\":\"bad offset\"}"); return; }
                addr = modBase.ToInt64() + off;
            }
            else if (a.Length == 0)
            {
                onDone($"{{\"ok\":true,\"base\":\"0x{modBase.ToInt64():X}\"}}");
                return;
            }
            else if (!TryParseAddr(a, out addr)) { onDone("{\"ok\":false,\"error\":\"bad addr\"}"); return; }
            int len = int.TryParse(lenText, out int l) ? Math.Max(8, Math.Min(l, 8192)) : 256;
            if (!DiagReadable(addr, len)) { onDone($"{{\"ok\":false,\"error\":\"unreadable\",\"addr\":\"0x{addr:X}\"}}"); return; }
            var buf = new byte[len];
            if (!SafeRead(addr, buf, len)) { onDone($"{{\"ok\":false,\"error\":\"read_failed\",\"addr\":\"0x{addr:X}\"}}"); return; }
            var sb = new StringBuilder();
            sb.Append($"{{\"ok\":true,\"base\":\"0x{modBase.ToInt64():X}\",\"addr\":\"0x{addr:X}\",\"hex\":\"");
            foreach (var bt in buf) sb.Append(bt.ToString("x2"));
            sb.Append("\"}");
            onDone(sb.ToString());
        }

        /// <summary>
        /// Read-only scan of committed, writable private memory for an 8/4/2/1-byte value.
        /// GET /api/diag/memscan?value=0x...&amp;size=8&amp;max=64&amp;align=8
        /// </summary>
        private void HandleDiagMemScan(string valueText, string sizeText, string maxText, string alignText, Action<string> onDone)
        {
            if (!Win32RamAccessor.Supported) { onDone("{\"ok\":false,\"error\":\"ram_requires_windows_x64\"}"); return; }
            if (!TryParseAddr(valueText, out long value)) { onDone("{\"ok\":false,\"error\":\"bad value\"}"); return; }
            int size = int.TryParse(sizeText, out int sz) && (sz == 1 || sz == 2 || sz == 4 || sz == 8) ? sz : 8;
            int max = int.TryParse(maxText, out int mx) ? Math.Max(1, Math.Min(mx, 2000)) : 64;
            int align = int.TryParse(alignText, out int al) && al > 0 ? al : size;
            var hits = new List<long>();
            var sw = Stopwatch.StartNew();
            long cur = 0x10000;
            long regionsScanned = 0;
            long bytesScanned = 0;
            var buf = new byte[1 << 20];
            bool timedOut = false;
            while (cur < 0x7FFFFFFF0000 && hits.Count < max)
            {
                if (sw.ElapsedMilliseconds > 20000) { timedOut = true; break; }
                if (VirtualQuery(new IntPtr(cur), out var mbi, (IntPtr)Marshal.SizeOf<DiagMemBasicInfo>()) == IntPtr.Zero) break;
                long rBase = mbi.BaseAddress.ToInt64();
                long rSize = mbi.RegionSize.ToInt64();
                bool rw = (mbi.Protect & (0x04 | 0x40)) != 0 && (mbi.Protect & 0x100) == 0;
                if (mbi.State == 0x1000 && mbi.Type == 0x20000 && rw)
                {
                    regionsScanned++;
                    for (long off = 0; off < rSize && hits.Count < max; off += buf.Length)
                    {
                        int chunk = (int)Math.Min(buf.Length, rSize - off);
                        if (!SafeRead(rBase + off, buf, chunk)) break;
                        bytesScanned += chunk;
                        for (int i = 0; i + size <= chunk; i += align)
                        {
                            long v = size == 8 ? BitConverter.ToInt64(buf, i)
                                : size == 4 ? BitConverter.ToUInt32(buf, i)
                                : size == 2 ? BitConverter.ToUInt16(buf, i)
                                : buf[i];
                            if (v == value) { hits.Add(rBase + off + i); if (hits.Count >= max) break; }
                        }
                    }
                }
                cur = rBase + rSize;
            }
            var sb = new StringBuilder();
            sb.Append($"{{\"ok\":true,\"ms\":{sw.ElapsedMilliseconds},\"timedOut\":{(timedOut ? "true" : "false")},\"regions\":{regionsScanned},\"mb\":{bytesScanned >> 20},\"hits\":[");
            for (int i = 0; i < hits.Count; i++) { if (i > 0) sb.Append(','); sb.Append($"\"0x{hits[i]:X}\""); }
            sb.Append("]}");
            onDone(sb.ToString());
        }
    }
}
