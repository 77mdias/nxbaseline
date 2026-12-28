"use client";

import { OutOfBounds } from "./out-of-bounds";

/** The server has already logged it, and the message never comes here. */
export const ServerFailed = () => <OutOfBounds reason="Algo falhou do nosso lado. Já registramos." />;
