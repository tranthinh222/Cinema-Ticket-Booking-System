import { cn } from "@/lib/utils";

/** Shared frame of the sign-in, sign-up and email verification pages. */
export function AuthPage({ title, description, children, className }) {
  return (
    <section className={cn("mx-auto flex w-full max-w-md flex-col gap-6", className)}>
      <title>{`${title} | StarReel`}</title>
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {description && <p className="leading-7 text-muted-foreground">{description}</p>}
      </header>
      {children}
    </section>
  );
}

export const authLinkClass =
  "inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4";
