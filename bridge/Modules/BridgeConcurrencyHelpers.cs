using System;
using System.Collections.Generic;
using System.Threading;

namespace FM27StudioBridge
{
    // [v6.3.3] Single-flight FIFO concurrency gate for Native SI.Bindable read endpoints.
    // Prevents FM27's C++ game_plugin.dll binding dispatcher from being flooded/deadlocked
    // when multiple heavy HTTP read requests arrive in the same Unity frame.
    internal sealed class NativeReadConcurrencyGate
    {
        public const int DefaultMaxQueued = 48;
        public const int DefaultWatchdogMs = 28000;
        public const string BusyErrorJson =
            "{\"ok\":false,\"code\":\"bridge_busy\",\"error\":\"FM27 Bridge đang bận xử lý nhiều yêu cầu đọc cùng lúc — vui lòng thử lại sau giây lát.\"}";
        public const string CancelledErrorJson =
            "{\"ok\":false,\"code\":\"cancelled\",\"error\":\"Request cancelled\"}";

        private sealed class PendingRead
        {
            public Func<bool> IsCancelled;
            public Action<Action> Work;
            public Action<string> OnAborted;
        }

        private readonly object _lock = new object();
        private readonly Queue<PendingRead> _queue = new Queue<PendingRead>();
        private readonly int _maxQueued;
        private readonly int _watchdogMs;
        private readonly Action<Action> _dispatchNext;
        private readonly Func<int, Action, Action> _scheduleWatchdog;
        private readonly Action<string> _log;

        private bool _busy;
        private long _totalExecuted;
        private long _droppedCancelled;
        private long _rejectedBusy;
        private long _watchdogReleases;

        public NativeReadConcurrencyGate(
            int maxQueued = DefaultMaxQueued,
            int watchdogMs = DefaultWatchdogMs,
            Action<Action> dispatchNext = null,
            Func<int, Action, Action> scheduleWatchdog = null,
            Action<string> log = null)
        {
            _maxQueued = Math.Max(1, maxQueued);
            _watchdogMs = Math.Max(100, watchdogMs);
            _dispatchNext = dispatchNext;
            _scheduleWatchdog = scheduleWatchdog;
            _log = log;
        }

        public bool IsBusy { get { lock (_lock) return _busy; } }
        public int QueuedCount { get { lock (_lock) return _queue.Count; } }
        public long TotalExecuted => Interlocked.Read(ref _totalExecuted);
        public long DroppedCancelled => Interlocked.Read(ref _droppedCancelled);
        public long RejectedBusy => Interlocked.Read(ref _rejectedBusy);
        public long WatchdogReleases => Interlocked.Read(ref _watchdogReleases);

        public void Enqueue(Func<bool> isCancelled, Action<Action> work, Action<string> onAborted)
        {
            if (work == null)
            {
                onAborted?.Invoke(CancelledErrorJson);
                return;
            }
            if (isCancelled != null && isCancelled())
            {
                Interlocked.Increment(ref _droppedCancelled);
                onAborted?.Invoke(CancelledErrorJson);
                return;
            }

            PendingRead immediate = null;
            bool rejected = false;
            lock (_lock)
            {
                if (!_busy)
                {
                    _busy = true;
                    immediate = new PendingRead
                    {
                        IsCancelled = isCancelled,
                        Work = work,
                        OnAborted = onAborted
                    };
                }
                else if (_queue.Count >= _maxQueued)
                {
                    rejected = true;
                }
                else
                {
                    _queue.Enqueue(new PendingRead
                    {
                        IsCancelled = isCancelled,
                        Work = work,
                        OnAborted = onAborted
                    });
                }
            }

            if (rejected)
            {
                Interlocked.Increment(ref _rejectedBusy);
                onAborted?.Invoke(BusyErrorJson);
                return;
            }

            if (immediate != null)
            {
                RunItem(immediate);
            }
        }

        private void RunItem(PendingRead item)
        {
            if (item.IsCancelled != null && item.IsCancelled())
            {
                Interlocked.Increment(ref _droppedCancelled);
                try { item.OnAborted?.Invoke(CancelledErrorJson); } catch { }
                AdvanceQueue();
                return;
            }

            Interlocked.Increment(ref _totalExecuted);
            int released = 0;
            Action cancelWatchdog = null;

            Action release = () =>
            {
                if (Interlocked.Exchange(ref released, 1) != 0) return;
                var cancelWd = Interlocked.Exchange(ref cancelWatchdog, null);
                try { cancelWd?.Invoke(); } catch { }
                AdvanceQueue();
            };

            if (_scheduleWatchdog != null)
            {
                try
                {
                    cancelWatchdog = _scheduleWatchdog(_watchdogMs, () =>
                    {
                        if (Volatile.Read(ref released) != 0) return;
                        Interlocked.Increment(ref _watchdogReleases);
                        _log?.Invoke($"[NativeReadGate] Watchdog released stalled read slot after {_watchdogMs}ms");
                        release();
                    });
                }
                catch { }
            }

            try
            {
                item.Work(release);
            }
            catch (Exception ex)
            {
                _log?.Invoke("[NativeReadGate] Handler exception: " + ex.Message);
                try { item.OnAborted?.Invoke($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}"); } catch { }
                release();
            }
        }

        private void AdvanceQueue()
        {
            while (true)
            {
                PendingRead next = null;
                lock (_lock)
                {
                    if (_queue.Count == 0)
                    {
                        _busy = false;
                        return;
                    }
                    next = _queue.Dequeue();
                }

                if (next.IsCancelled != null && next.IsCancelled())
                {
                    Interlocked.Increment(ref _droppedCancelled);
                    try { next.OnAborted?.Invoke(CancelledErrorJson); } catch { }
                    continue;
                }

                var captured = next;
                if (_dispatchNext != null)
                {
                    _dispatchNext(() => RunItem(captured));
                }
                else
                {
                    RunItem(captured);
                }
                return;
            }
        }
    }

    // [v6.3.3] Iterative sliding-window throttle capping concurrent BindObjPropsWithContext
    // roots inside large per-person loops (/api/staff, /api/opposition, /api/squad).
    internal static class BoundedAsyncWindow
    {
        public const int DefaultBindWindow = 12;

        public static void Run(
            int totalCount,
            int maxConcurrency,
            Action<int, Action> startItem,
            Action onAllDone)
        {
            if (totalCount <= 0 || startItem == null)
            {
                onAllDone?.Invoke();
                return;
            }

            int limit = Math.Max(1, Math.Min(maxConcurrency, totalCount));
            var gate = new object();
            int nextIndex = 0;
            int active = 0;
            int completed = 0;
            bool pumping = false;
            int allDoneFired = 0;

            Action pump = null;
            pump = () =>
            {
                lock (gate)
                {
                    if (pumping) return;
                    pumping = true;
                }

                while (true)
                {
                    int idxToStart = -1;
                    bool shouldFireDone = false;

                    lock (gate)
                    {
                        if (completed >= totalCount)
                        {
                            pumping = false;
                            shouldFireDone = true;
                        }
                        else if (active < limit && nextIndex < totalCount)
                        {
                            idxToStart = nextIndex++;
                            active++;
                        }
                        else
                        {
                            pumping = false;
                        }
                    }

                    if (shouldFireDone)
                    {
                        if (Interlocked.Exchange(ref allDoneFired, 1) == 0)
                            onAllDone?.Invoke();
                        return;
                    }

                    if (idxToStart < 0)
                        return;

                    int itemDoneFlag = 0;
                    Action markItemDone = () =>
                    {
                        if (Interlocked.Exchange(ref itemDoneFlag, 1) != 0) return;
                        bool triggerAllDone = false;
                        bool needPump = false;
                        lock (gate)
                        {
                            active--;
                            completed++;
                            if (completed >= totalCount)
                                triggerAllDone = true;
                            else if (!pumping)
                                needPump = true;
                        }
                        if (triggerAllDone)
                        {
                            if (Interlocked.Exchange(ref allDoneFired, 1) == 0)
                                onAllDone?.Invoke();
                        }
                        else if (needPump)
                        {
                            pump();
                        }
                    };

                    try
                    {
                        startItem(idxToStart, markItemDone);
                    }
                    catch
                    {
                        markItemDone();
                    }
                }
            };

            pump();
        }
    }

    // [v6.3.3] Global transient SI.Bindable root throttle (<= 16 concurrent fm27s_ctx_* roots across ALL 10 modules).
    internal sealed class TransientBindSlotPool
    {
        public const int DefaultMaxConcurrent = 16;

        private readonly object _lock = new object();
        private readonly Queue<Action<Action>> _waitQueue = new Queue<Action<Action>>();
        private readonly int _maxConcurrent;
        private readonly Action<Action> _dispatchQueued;
        private int _active;
        private int _peakActive;
        private long _totalThrottled;

        public TransientBindSlotPool(int maxConcurrent = DefaultMaxConcurrent, Action<Action> dispatchQueued = null)
        {
            _maxConcurrent = Math.Max(1, maxConcurrent);
            _dispatchQueued = dispatchQueued;
        }

        public int ActiveCount { get { lock (_lock) return _active; } }
        public int PeakActive { get { lock (_lock) return _peakActive; } }
        public int QueuedCount { get { lock (_lock) return _waitQueue.Count; } }
        public long TotalThrottled => Interlocked.Read(ref _totalThrottled);

        public void AcquireAndRun(Action<Action> runWithRelease)
        {
            if (runWithRelease == null) return;

            bool runNow = false;
            lock (_lock)
            {
                if (_active < _maxConcurrent)
                {
                    _active++;
                    if (_active > _peakActive) _peakActive = _active;
                    runNow = true;
                }
                else
                {
                    _waitQueue.Enqueue(runWithRelease);
                }
            }

            if (!runNow)
            {
                Interlocked.Increment(ref _totalThrottled);
                return;
            }

            StartSlot(runWithRelease);
        }

        private void StartSlot(Action<Action> runWithRelease)
        {
            int released = 0;
            Action release = () =>
            {
                if (Interlocked.Exchange(ref released, 1) != 0) return;

                Action<Action> next = null;
                lock (_lock)
                {
                    if (_waitQueue.Count > 0)
                    {
                        // Transfer the active slot directly to next so _active never exceeds _maxConcurrent
                        next = _waitQueue.Dequeue();
                    }
                    else if (_active > 0)
                    {
                        _active--;
                    }
                }

                if (next != null)
                {
                    var captured = next;
                    if (_dispatchQueued != null)
                        _dispatchQueued(() => StartSlot(captured));
                    else
                        StartSlot(captured);
                }
            };

            try
            {
                runWithRelease(release);
            }
            catch
            {
                release();
                throw;
            }
        }
    }

    /// <summary>
    /// Resilient HTTP listener bind coordinator.
    /// If port 27027 is temporarily held at FM27 startup (e.g. a previous fm.exe is still exiting
    /// or two instances briefly overlapped, causing HttpListenerException 183), automatically retries
    /// on a gentle cadence (2s -&gt; 3s -&gt; 5s) with rate-limited logging until bound or stopped.
    /// </summary>
    internal sealed class HttpBindRetryCoordinator
    {
        private readonly Func<string> _tryStart;
        private readonly Func<int, Action, Action> _scheduleDelayed;
        private readonly Action<string> _log;
        private readonly object _lock = new object();

        private bool _started;
        private bool _stopped;
        private int _attempts;
        private Action _cancelPending;

        public bool IsStarted { get { lock (_lock) return _started; } }
        public bool IsStopped { get { lock (_lock) return _stopped; } }
        public int AttemptCount { get { lock (_lock) return _attempts; } }

        public HttpBindRetryCoordinator(
            Func<string> tryStart,
            Func<int, Action, Action> scheduleDelayed,
            Action<string> log = null)
        {
            _tryStart = tryStart ?? throw new ArgumentNullException(nameof(tryStart));
            _scheduleDelayed = scheduleDelayed ?? throw new ArgumentNullException(nameof(scheduleDelayed));
            _log = log;
        }

        public static int ComputeRetryDelayMs(int failedAttempt)
        {
            if (failedAttempt <= 1) return 2000;
            if (failedAttempt <= 5) return 3000;
            return 5000;
        }

        public static bool ShouldLogFailure(int failedAttempt)
        {
            return failedAttempt == 1 || failedAttempt == 5 || failedAttempt == 10 || (failedAttempt > 10 && failedAttempt % 20 == 0);
        }

        public bool TryStartOrScheduleRetry()
        {
            int attempt;
            lock (_lock)
            {
                if (_started || _stopped) return _started;
                _cancelPending = null;
                _attempts++;
                attempt = _attempts;
            }

            string error = null;
            try
            {
                error = _tryStart();
            }
            catch (Exception ex)
            {
                error = $"{ex.GetType().Name}: {ex.Message}";
            }

            if (string.IsNullOrEmpty(error))
            {
                lock (_lock)
                {
                    _started = true;
                    _cancelPending = null;
                }
                if (attempt > 1)
                    _log?.Invoke($"[HttpBind] Recovered! HTTP API listening at http://127.0.0.1:27027/api/ after {attempt} attempts.");
                else
                    _log?.Invoke("HTTP API listening at http://127.0.0.1:27027/api/");
                return true;
            }

            int delayMs = ComputeRetryDelayMs(attempt);
            bool shouldSchedule;
            lock (_lock)
            {
                shouldSchedule = !_started && !_stopped;
            }
            if (!shouldSchedule) return false;

            if (ShouldLogFailure(attempt))
            {
                _log?.Invoke($"[HttpBind] Port 27027 unavailable on attempt #{attempt} ({error}); retrying every {delayMs / 1000}s until free...");
            }

            Action cancel = _scheduleDelayed(delayMs, () => TryStartOrScheduleRetry());
            lock (_lock)
            {
                if (_started || _stopped)
                {
                    try { cancel?.Invoke(); } catch { }
                }
                else
                {
                    _cancelPending = cancel;
                }
            }
            return false;
        }

        public void Stop()
        {
            Action cancel;
            lock (_lock)
            {
                _stopped = true;
                cancel = _cancelPending;
                _cancelPending = null;
            }
            try { cancel?.Invoke(); } catch { }
        }
    }
}
