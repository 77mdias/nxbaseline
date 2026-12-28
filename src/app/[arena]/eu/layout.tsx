import { panelViewport } from "@/components/app-head";
import { panelLayout } from "@/components/shell/panel-layout";
import { menu } from "./menu";

export const viewport = panelViewport;

export default panelLayout("eu", ["aluno", "socio", "responsavel"], menu);
