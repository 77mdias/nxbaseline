import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

/** Proves the tools, not a screen: focus, typing, click and state work in the simulated DOM. */
function Form() {
  const [sent, setSent] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setSent(String(new FormData(event.currentTarget).get("nome")));
      }}
    >
      <label>
        Nome <input name="nome" />
      </label>
      <button type="submit">Enviar</button>
      <output>{sent}</output>
    </form>
  );
}

describe("a form in the simulated DOM", () => {
  it("is filled and sent with the keyboard alone", async () => {
    const user = userEvent.setup();
    render(<Form />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Nome"));
    await user.keyboard("Arena Exemplo");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Enviar" }));
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status").textContent).toBe("Arena Exemplo");
  });

  it("is sent with a click, and starts empty in each test", async () => {
    const user = userEvent.setup();
    render(<Form />);
    expect(screen.getByRole("status").textContent).toBe("");
    await user.type(screen.getByLabelText("Nome"), "Praia Exemplo");
    await user.click(screen.getByRole("button", { name: "Enviar" }));
    expect(screen.getByRole("status").textContent).toBe("Praia Exemplo");
  });
});
