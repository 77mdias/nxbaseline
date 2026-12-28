"use client";

import { type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../ui/button";
import { ExampleTag, StatusTag } from "../ui/tag";
import { useHydrated } from "../use-hydrated";

type Step = "start" | "paid" | "received" | "released";

type Point = { x: number; y: number };

function Status({ done, children }: { done: boolean; children: string }) {
  return (
    <span className="confirm" key={String(done)}>
      <StatusTag status={done ? "paid" : "due"}>{children}</StatusTag>
    </span>
  );
}

/** Pays an invented bill and follows it to the other two screens. Without JavaScript, it shows how that ends. */

export function PixDemo() {
  const [step, setStep] = useState<Step>("start");
  const hydrated = useHydrated();
  const court = useRef<HTMLDivElement>(null);
  const ball = useRef<HTMLDivElement>(null);
  const pay = useRef<HTMLButtonElement>(null);
  const manager = useRef<HTMLSpanElement>(null);
  const teacher = useRef<HTMLParagraphElement>(null);

  /** The ball crosses the net, from the middle of one element to the middle of the other. */
  async function fly(from: RefObject<HTMLElement | null>, to: RefObject<HTMLElement | null>) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!court.current || !from.current || !to.current) return;
    const base = court.current.getBoundingClientRect();
    const middle = (element: HTMLElement): Point => {
      const box = element.getBoundingClientRect();
      return { x: box.left - base.left + box.width / 2, y: box.top - base.top + box.height / 2 };
    };
    const start = middle(from.current);
    const end = middle(to.current);
    const top = Math.min(start.y, end.y) - 70;
    const frames = Array.from({ length: 13 }, (_, index) => {
      const t = index / 12;
      const u = 1 - t;
      const x = u * start.x + t * end.x;
      const y = u * u * start.y + 2 * u * t * top + t * t * end.y;
      return { opacity: 1, transform: `translate(${x}px, ${y}px)` };
    });
    await ball.current?.animate(frames, { duration: 600, easing: "ease-in-out" }).finished;
  }

  async function play() {
    setStep("paid");
    await fly(pay, manager);
    setStep("received");
    await fly(manager, teacher);
    setStep("released");
  }

  function replay() {
    // The button only takes the focus after it is on again.
    flushSync(() => setStep("start"));
    pay.current?.focus();
  }

  const released = !hydrated || step === "released";
  const received = released || step === "received";
  const paid = received || step === "paid";

  return (
    <>
      <div className="court" ref={court}>
        <article aria-label="Tela da aluna" className="screen screen-student on-light">
          <header>
            <span>Aluna</span>
            <span>Marina Costa</span>
          </header>
          <p>Mensalidade de março</p>
          <p className="value">R$ 250,00</p>
          <p><Status done={paid}>{paid ? "Pago" : "Vence dia 15"}</Status></p>
          <p className="detail">
            Pix copia e cola<code>EXEMPLO-SEM-VALOR-DE-PAGAMENTO</code>
          </p>
          <Button
            className="mt-4 w-full disabled:bg-paid-pale! disabled:text-paid!"
            disabled={paid}
            onClick={play}
            ref={pay}
          >
            {paid ? "Pago" : "Pagar R$ 250,00"}
          </Button>
        </article>
        <article aria-label="Tela do gestor" className="screen screen-manager on-light">
          <header>
            <span>Gestor</span>
            <span>Caixa de março</span>
          </header>
          <p>Recebido</p>
          <p className="value">{received ? "R$ 25.000" : "R$ 24.750"}</p>
          <ul>
            <li>
              <span>
                <b>Marina Costa</b>
                <small>3x por semana, R$ 250,00</small>
              </span>
              <span ref={manager}><Status done={received}>{received ? "Pago" : "Vence dia 15"}</Status></span>
            </li>
            <li>
              <span>
                <b>Rafael Nunes</b>
                <small>4x por semana, R$ 300,00</small>
              </span>
              <StatusTag status="paid">Pago</StatusTag>
            </li>
            <li>
              <span>
                <b>Bia Moraes</b>
                <small>3x por semana, R$ 250,00</small>
              </span>
              <StatusTag status="paid">Pago</StatusTag>
            </li>
          </ul>
        </article>
        <article aria-label="Tela do professor" className="screen screen-teacher on-light">
          <header>
            <span>Professor</span>
            <span>Caio</span>
          </header>
          <p>Comissão da Marina</p>
          <p className="value">R$ 100,00</p>
          <p ref={teacher}><Status done={released}>{released ? "Liberada" : "Aguardando pagamento"}</Status></p>
          <p className="detail">Comissão de 40%. Só entra no fechamento depois que a aluna paga.</p>
        </article>
        <div className="ball" ref={ball} />
      </div>
      <div className="after">
        {/* The role only comes with the script, so that going back to the start is not read aloud. */}
        <p role={hydrated ? "status" : undefined}>
          <ExampleTag>Exemplo do projeto, com nomes e valores inventados</ExampleTag>{" "}
          {released
            ? "Marina pagou. O caixa subiu R$ 250,00 e a comissão do Caio foi liberada."
            : "Nenhuma cobrança é feita aqui."}
        </p>
        {step === "released" && (
          <Button onClick={replay} variant="outline">
            Ver de novo
          </Button>
        )}
      </div>
    </>
  );
}
