import {
  INTERNATIONAL_OFFERS,
  monthlyOfferLabel,
  PILOT_CLASSES,
} from "../supabase/functions/_shared/international-offers.ts";

export function renderSandboxOfferPage(
  market: keyof typeof INTERNATIONAL_OFFERS,
) {
  const offer = INTERNATIONAL_OFFERS[market];
  const country = market === "PT" ? "em Portugal" : "nos Estados Unidos";
  const heading = `Aulas de inglês online para brasileiros ${country}`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${heading} | Wise Wolf</title>
</head>
<body>
  <header>
    <a href="/">Wise Wolf</a>
    <nav aria-label="Idioma"><span aria-hidden="true">🇧🇷</span> Português (Brasil)</nav>
  </header>
  <main>
    <h1>${heading}</h1>
    <p>Aulas particulares ao vivo de ${PILOT_CLASSES.durationMinutes} minutos, ${PILOT_CLASSES.perWeek} vezes por semana.</p>
    <p>${monthlyOfferLabel(offer)}</p>
    <p>Prévia de teste. Matrículas indisponíveis nesta página.</p>
  </main>
</body>
</html>
`;
}

if (import.meta.main) {
  const market = Deno.args[0];
  if (market !== "PT" && market !== "US") throw new Error("Informe PT ou US");
  console.log(renderSandboxOfferPage(market));
}
