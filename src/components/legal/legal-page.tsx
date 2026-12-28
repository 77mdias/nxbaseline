import type { ReactNode } from "react";
import { SideBar } from "../sales/side-bar";
import "../sales/sales.css";
import "./legal.css";

/** The start of the person, and not the landing. */
const START = "/entrar";

export type LegalText = { title: string; intro: ReactNode; sections: { id: string; title: string; body: ReactNode }[] };

/** A text people accept or are told about in the app: the design of /privacidade, in the theme of the device. */
export function LegalPage({ text, version, date }: { text: LegalText; version: string; date: string }) {
  return (
    <div className="sales legal" data-theme="auto">
      <SideBar home={START}>
        <a className="back" href={START}>
          Ir para o início
        </a>
      </SideBar>
      <main className="policy">
        <div className="title">
          <h1 className="ds-text-display">{text.title}</h1>
          <p className="mt-5">{`Versão ${version}, vigente desde ${date}.`}</p>
          {text.intro}
        </div>
        <nav aria-label="Seções desta página">
          {text.sections.map(({ id, title }) => (
            <a href={`#${id}`} key={id}>
              {title}
            </a>
          ))}
        </nav>
        <div>
          {text.sections.map(({ id, title, body }) => (
            <section aria-labelledby={`t-${id}`} id={id} key={id}>
              <h2 id={`t-${id}`}>{title}</h2>
              {body}
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}

/** Below 1024 px each row is a block, where every cell says the name of its column. The first cell names the row. */
export function Table({ head, rows }: { head?: string[]; rows: [name: ReactNode, ...cells: ReactNode[]][] }) {
  return (
    <table>
      {head && (
        <thead>
          <tr>
            {head.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {rows.map(([name, ...cells], row) => (
          <tr key={row}>
            <th data-column={head?.[0]} scope="row">
              {name}
            </th>
            {cells.map((cell, column) => (
              <td data-column={head?.[column + 1]} key={column}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
