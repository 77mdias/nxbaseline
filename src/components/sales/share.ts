import type { Metadata } from "next";

/** Title, description, official address and the card shown when someone shares the page. */
export function shareable(path: string, title: string, description: string): Metadata {
  const image = {
    url: "/landing/compartilhar.png",
    width: 1200,
    height: 630,
    alt: "NxBaseline: o mês inteiro numa tela. Em construção.",
  };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", locale: "pt_BR", siteName: "NxBaseline", url: path, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
