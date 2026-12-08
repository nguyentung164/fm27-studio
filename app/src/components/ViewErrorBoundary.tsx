import React from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";

export interface ViewErrorBoundaryProps {
  tabName: string;
  resetKey?: string | number;
  onReset?: () => void;
  children: React.ReactNode;
}

interface ViewErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string;
  copied: boolean;
}

export class ViewErrorBoundary extends React.Component<
  ViewErrorBoundaryProps,
  ViewErrorBoundaryState
> {
  private copyTimer: number | null = null;

  constructor(props: ViewErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: "",
      copied: false,
    };
  }

  static getDerivedStateFromError(
    error: Error
  ): Partial<ViewErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ViewErrorBoundary:${this.props.tabName}]`, error, info);
    this.setState({
      componentStack: info.componentStack ?? "",
    });
  }

  componentDidUpdate(prevProps: ViewErrorBoundaryProps): void {
    if (
      this.state.hasError &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.clearCopyTimer();
      this.setState({
        hasError: false,
        error: null,
        componentStack: "",
        copied: false,
      });
    }
  }

  componentWillUnmount(): void {
    this.clearCopyTimer();
  }

  private clearCopyTimer(): void {
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private handleReset = (): void => {
    this.clearCopyTimer();
    this.setState({
      hasError: false,
      error: null,
      componentStack: "",
      copied: false,
    });
    this.props.onReset?.();
  };

  private buildErrorReport(): string {
    const { tabName } = this.props;
    const { error, componentStack } = this.state;
    const lines: string[] = [
      "=== FM27 Studio — Báo cáo lỗi màn hình ===",
      `Thời gian: ${new Date().toISOString()}`,
      `Màn hình: ${tabName}`,
      `Lỗi: ${error?.name || "Error"}: ${error?.message || "Lỗi không xác định"}`,
    ];
    if (error?.stack) {
      lines.push("", "--- Stack Trace ---", error.stack.trim());
    }
    if (componentStack.trim()) {
      lines.push("", "--- Component Stack ---", componentStack.trim());
    }
    return lines.join("\n");
  }

  private handleCopyDetails = async (): Promise<void> => {
    const report = this.buildErrorReport();
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(report);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = report;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        ta.remove();
      } catch {
        copied = false;
      }
    }

    if (copied) {
      this.clearCopyTimer();
      this.setState({ copied: true });
      this.copyTimer = window.setTimeout(() => {
        this.copyTimer = null;
        this.setState({ copied: false });
      }, 2200);
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { tabName } = this.props;
    const { error, componentStack, copied } = this.state;
    const errorMessage =
      error?.message?.trim() ||
      "Đã xảy ra lỗi không mong muốn khi hiển thị màn hình này.";
    const stackDetails = [
      error?.stack?.trim() || "",
      componentStack.trim()
        ? `Component Stack:\n${componentStack.trim()}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    return (
      <div className="w-full min-h-[380px] flex items-center justify-center p-4 sm:p-6 animate-enter">
        <div
          role="alert"
          className="surface-card rounded-[20px] w-full max-w-[600px] p-5 sm:p-6 space-y-4"
        >
          {/* Header */}
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-rose-500">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Cô lập sự cố giao diện</span>
              </div>
              <h2 className="text-[16px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
                Màn hình &ldquo;{tabName}&rdquo; gặp sự cố hiển thị
              </h2>
              <p className="text-[12px] ink-secondary mt-1 leading-relaxed">
                Lỗi đã được cô lập an toàn trong màn hình này — các tab khác (
                <span className="font-semibold ink-primary">Trình sửa</span>,{" "}
                <span className="font-semibold ink-primary">Kho gốc</span>,{" "}
                <span className="font-semibold ink-primary">Đội hình</span>) và
                tiến trình FM27 vẫn hoạt động bình thường, dữ liệu của bạn hoàn
                toàn không bị ảnh hưởng.
              </p>
            </div>
          </div>

          {/* Primary Error Message */}
          <div className="surface-well rounded-xl p-3 font-mono-code text-xs ink-primary break-words whitespace-pre-wrap">
            {error?.name && error.name !== "Error" ? `${error.name}: ` : ""}
            {errorMessage}
          </div>

          {/* Collapsible Stack Trace */}
          {stackDetails && (
            <details className="group">
              <summary className="list-none cursor-pointer select-none inline-flex items-center gap-1.5 text-[11.5px] font-semibold ink-secondary hover:ink-primary transition-colors">
                <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180" />
                <span>Xem chi tiết kỹ thuật (Stack trace)</span>
              </summary>
              <pre className="surface-well rounded-xl p-3 mt-2 font-mono-code text-[10.5px] leading-relaxed ink-secondary overflow-x-auto max-h-56 whitespace-pre-wrap break-words">
                {stackDetails}
              </pre>
            </details>
          )}

          {/* Action Buttons */}
          <div className="pt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="btn-primary h-9 px-4 rounded-xl text-[12.5px] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Tải lại màn hình này</span>
            </button>

            <button
              type="button"
              onClick={() => void this.handleCopyDetails()}
              className="btn-tonal h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="text-accent">Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 ink-secondary shrink-0" />
                  <span>Sao chép chi tiết lỗi</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ViewErrorBoundary;
