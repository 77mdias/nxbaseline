import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";

const STATUS = {
  paid: { className: "ds-tag-paid", icon: "check" },
  due: { className: "ds-tag-due", icon: "clock" },
  late: { className: "ds-tag-late", icon: "alert" },
  over: { className: "ds-tag-due", icon: "close" },
} satisfies Record<string, { className: string; icon: IconName }>;

/** The text carries the status ("Pago dia 4", "Vence dia 15", "Atrasado 7 dias"); color and icon only repeat it. */
export function StatusTag({ status, children }: { status: keyof typeof STATUS; children: ReactNode }) {
  const { className, icon } = STATUS[status];
  return (
    <span className={`${className} items-center whitespace-nowrap py-1 pr-2.5 pl-[7px]`}>
      <Icon className="size-4 stroke-[2.5]" name={icon} />
      {children}
    </span>
  );
}

/** Marks invented names and numbers. */
export function ExampleTag({ children = "Exemplo" }: { children?: ReactNode }) {
  return <span className="inline-block rounded-sm border border-current px-[7px] py-px font-body text-[13px] leading-normal font-bold font-stretch-normal">{children}</span>;
}
