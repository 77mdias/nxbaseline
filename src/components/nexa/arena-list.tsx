import { lacksPrivacyData, type NexaArena, PLAN_NAMES, trial } from "@/lib/nexa";
import { StatusTag } from "../ui/tag";

const STATUS = {
  ativa: { status: "paid", label: "Ativa" },
  restrita: { status: "late", label: "Restrita" },
  encerrada: { status: "over", label: "Encerrada" },
} as const;

export const ArenaStatus = ({ situacao }: Pick<NexaArena, "situacao">) => (
  <StatusTag status={STATUS[situacao].status}>{STATUS[situacao].label}</StatusTag>
);

const missing = (arena: NexaArena) => [
  ...(arena.teve_gestor ? [] : ["Gestor"]),
  ...(lacksPrivacyData(arena) ? ["Dados para a autorização"] : []),
];

const COLUMNS = ["Arena", "Organização", "Teste", "Situação", "Falta"];

/** A table in a computer. Below that, two lines for each arena, and the whole of them is the link. */
export const ArenaList = ({ arenas }: { arenas: NexaArena[] }) => (
  <>
    <table className="w-full border-collapse text-left text-base max-lg:hidden">
      <thead>
        <tr className="border-b-2 border-border">
          {COLUMNS.map((name) => (
            <th className="py-2 pr-6 text-label" key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {arenas.map((arena) => (
          <tr className="border-b-2 border-border align-top *:py-3 *:pr-6" key={arena.id}>
            <th className="font-normal" scope="row">
              <a className="ds-text-h-card -my-2.5 inline-flex min-h-11 items-center wrap-anywhere hover:text-brand" href={`/nexa/arenas/${arena.id}`}>
                {arena.nome}
              </a>
              <span className="mt-1 block text-text-soft wrap-anywhere">/{arena.slug}</span>
            </th>
            <td>
              <span className="wrap-anywhere">{arena.organizacao.nome}</span>
              <span className="mt-1 block text-text-soft">{PLAN_NAMES[arena.organizacao.plano]}</span>
            </td>
            <td>{trial(arena.organizacao)}</td>
            <td>
              <ArenaStatus situacao={arena.situacao} />
            </td>
            <td>
              {missing(arena).map((what) => (
                <span className="block font-bold" key={what}>
                  {what}
                </span>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>

    <ul className="border-t-2 border-border lg:hidden">
      {arenas.map((arena) => (
        <li className="border-b-2 border-border" key={arena.id}>
          <a className="grid gap-1 py-3 hover:text-brand" href={`/nexa/arenas/${arena.id}`}>
            <span className="flex items-start justify-between gap-3">
              <strong className="ds-text-h-card wrap-anywhere">{arena.nome}</strong>
              <ArenaStatus situacao={arena.situacao} />
            </span>
            <span className="flex flex-wrap justify-between gap-x-3 text-base">
              <span className="text-text-soft wrap-anywhere">{arena.organizacao.nome}</span>
              {missing(arena).length > 0 && <span className="font-bold">Falta: {missing(arena).join(" · ")}</span>}
            </span>
          </a>
        </li>
      ))}
    </ul>
  </>
);
