// Text-Import für Tests (SCRUM-458): `import css from './x.css' with { loader: 'text' };` liefert den Dateiinhalt.
// Nötig, seit Komponenten-Styles global geladen werden und Unit-Tests sie bei Bedarf selbst einfügen.
declare module '*.css' {
  const text: string;
  export default text;
}
