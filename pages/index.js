import Head from "next/head";

const criticalCss =
  "html,body{margin:0;height:100%;background:#000}" +
  "#__next{height:100%;color:#fff;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif}" +
  "h1{margin:0;font-size:clamp(3rem,15vw,12rem);font-weight:800;letter-spacing:0.12em;user-select:none}";

const homeContent = (
  <>
    <Head>
      <title>ROVARIS</title>
      <style>{criticalCss}</style>
    </Head>
    <h1>ROVARIS</h1>
  </>
);

export default function Home() {
  return homeContent;
}
