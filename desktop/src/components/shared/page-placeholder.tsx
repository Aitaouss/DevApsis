interface PagePlaceholderProps {
  title: string;
  description: string;
}

export function PagePlaceholder({ title, description }: PagePlaceholderProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>

        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="flex min-h-64 items-center justify-center rounded-panel border border-dashed">
        <p className="text-sm text-muted-foreground">
          This module is not implemented yet.
        </p>
      </div>
    </div>
  );
}
