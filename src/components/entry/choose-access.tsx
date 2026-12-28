"use client";

import type { Link } from "@/contracts/acesso";
import { LAST_ACCESS, panelPath, ROLE_NAMES } from "@/lib/entry";
import { Icon } from "../ui/icon";
import { EntryFrame } from "./entry-frame";

/** Only the address of the arena and the role, and only sent to this page. */
function remember({ arena, papel }: Link) {
  document.cookie = `${LAST_ACCESS}=${arena.slug}.${papel}; Path=/entrar/acessos; Max-Age=31536000; SameSite=Lax; Secure`;
}

export const ChooseAccess = ({ links }: { links: Link[] }) => (
  <EntryFrame title="Onde você quer entrar?">
    <ul className="border-t-2 border-border">
      {links.map((link) => (
        <li className="border-b-2 border-border" key={panelPath(link) + link.papel}>
          <a
            className="flex min-h-16 items-center justify-between gap-4 py-2 hover:text-brand"
            href={panelPath(link)}
            onClick={() => remember(link)}
          >
            <span>
              <strong className="ds-text-h-card">{link.arena.nome}</strong>, {ROLE_NAMES[link.papel]}
            </span>
            <Icon className="size-6" name="forward" />
          </a>
        </li>
      ))}
    </ul>
  </EntryFrame>
);
