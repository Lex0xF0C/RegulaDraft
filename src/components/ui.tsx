import { Component, type ComponentProps, type ReactNode } from 'react';

export const Surface = ({
  inset = false,
  className = '',
  ...p
}: ComponentProps<'div'> & { inset?: boolean }) => (
  <div
    className={`min-w-0 rounded-card text-foreground ${
      inset ? 'bg-background border border-border' : 'bg-surface border border-border'
    } ${className}`}
    {...p}
  />
);

const tones = {
  primary: 'bg-primary text-primary-foreground border border-primary',
  quiet: 'border border-border bg-surface text-foreground hover:bg-background',
  danger: 'border border-accent/40 bg-surface text-accent hover:bg-accent/10',
  ghost: 'border border-transparent bg-transparent text-muted hover:text-foreground hover:bg-background',
};

export const Button = ({
  tone = 'primary',
  size = 'md',
  type = 'button',
  className = '',
  ...p
}: ComponentProps<'button'> & {
  tone?: keyof typeof tones;
  size?: 'sm' | 'md';
}) => {
  const sizeClass =
    size === 'sm' ? 'min-h-8 px-2.5 text-xs' : 'min-h-10 px-3.5 text-sm';
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${sizeClass} ${tones[tone]} ${className}`}
      {...p}
    />
  );
};

export const Field = ({
  label,
  hint,
  className = '',
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) => (
  <label className={`flex flex-col gap-1 min-w-0 ${className}`}>
    <span className="text-xs font-medium text-muted flex items-center justify-between gap-2">
      <span>{label}</span>
      {hint && <span className="text-[11px] font-normal text-muted">{hint}</span>}
    </span>
    {children}
  </label>
);

export const inputClassName =
  'min-h-9 w-full min-w-0 rounded-control border border-border bg-surface px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary';

export const selectClassName =
  'min-h-9 w-full min-w-0 rounded-control border border-border bg-surface px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '予期しないエラーが発生しました。',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-dvh flex items-center justify-center bg-background p-6"
        >
          <Surface className="max-w-lg p-6 space-y-4">
            <h1 className="text-lg font-semibold text-foreground">
              エディタの描画中にエラーが発生しました
            </h1>
            <p className="text-sm text-muted">{this.state.errorMessage}</p>
            <Button onClick={() => window.location.reload()}>
              再読み込み
            </Button>
          </Surface>
        </div>
      );
    }
    return this.props.children;
  }
}
