import * as React from "react";
import { cn } from "@/design-system";

export interface FormLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
}

export function FormLabel({ className, required, children, ...props }: FormLabelProps) {
  return (
    <label
      className={cn(
        "block text-sm font-medium leading-snug text-[var(--hp-text-primary)]",
        className
      )}
      {...props}
    >
      {children}
      {required ? <span className="ml-0.5 text-[var(--hp-error-fg)]" aria-hidden="true">*</span> : null}
    </label>
  );
}

export function FormDescription({ className, children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn("text-xs leading-relaxed text-[var(--hp-text-muted)]", className)} {...props}>
      {children}
    </p>
  );
}

export function FormError({ className, children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  if (!children) return null;
  return (
    <p role="alert" className={cn("text-xs font-medium leading-relaxed text-[var(--hp-error-fg)]", className)} {...props}>
      {children}
    </p>
  );
}

export interface FormFieldProps {
  label?: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  description?: React.ReactNode;
  error?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * 统一表单字段包装器：标签权重显著高于占位符，提供清晰间距与校验反馈。
 */
export function FormField({
  label,
  htmlFor,
  required,
  description,
  error,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn("space-y-2", className)}>
      {label ? (
        <FormLabel htmlFor={htmlFor} required={required}>
          {label}
        </FormLabel>
      ) : null}
      {children}
      {error ? <FormError>{error}</FormError> : null}
      {description ? <FormDescription>{description}</FormDescription> : null}
    </div>
  );
}
