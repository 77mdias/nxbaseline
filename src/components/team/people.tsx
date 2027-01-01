import type { ReactNode } from "react";

type Person = { pessoa_id: string; nome: string; email: string };

type PeopleProps<P extends Person> = {
  /** Id of the title of the list. */
  labelledBy: string;
  people: P[];
  /** The column between the e-mail and the action. */
  detail: string;
  renderDetail: (person: P) => ReactNode;
  renderAction: (person: P) => ReactNode;
};

/** A table in a computer. Below that, the lines of each person, with the action at the side when there is room. */
export const People = <P extends Person>({ labelledBy, people, detail, renderDetail, renderAction }: PeopleProps<P>) => (
  <>
    <table aria-labelledby={labelledBy} className="w-full border-collapse text-left text-base max-lg:hidden">
      <thead>
        <tr className="border-b-2 border-border text-label *:py-2 *:pr-6">
          <th scope="col">Nome</th>
          <th scope="col">E-mail</th>
          <th scope="col">{detail}</th>
          <th scope="col">
            <span className="sr-only">Ação</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {people.map((person) => (
          <tr className="border-b-2 border-border *:py-3 *:pr-6" key={person.pessoa_id}>
            <th className="ds-text-h-card wrap-anywhere" scope="row">
              {person.nome}
            </th>
            <td className="wrap-anywhere">{person.email}</td>
            <td className="whitespace-nowrap">{renderDetail(person)}</td>
            <td className="pr-0! text-right">{renderAction(person)}</td>
          </tr>
        ))}
      </tbody>
    </table>

    <ul aria-labelledby={labelledBy} className="border-t-2 border-border lg:hidden">
      {people.map((person) => (
        <li className="grid gap-3 border-b-2 border-border py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center" key={person.pessoa_id}>
          <div className="grid gap-1 text-base">
            <strong className="ds-text-h-card wrap-anywhere">{person.nome}</strong>
            <span className="text-text-soft wrap-anywhere">{person.email}</span>
            {renderDetail(person)}
          </div>
          <div className="empty:hidden">{renderAction(person)}</div>
        </li>
      ))}
    </ul>
  </>
);
