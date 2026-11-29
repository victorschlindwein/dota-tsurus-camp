import Head from "next/head";

export default function Home() {
  return (
    <>
      <Head>
        <title>ROVARIS</title>
      </Head>
      <style>{`
        html, body, #__next {
          margin: 0;
          padding: 0;
          width: 100%;
          height: 100%;
          background: #000;
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: system-ui, -apple-system, sans-serif;
        }
        h1 {
          margin: 0;
          font-size: clamp(3rem, 15vw, 12rem);
          font-weight: 800;
          letter-spacing: 0.12em;
          user-select: none;
        }
      `}</style>
      <h1>ROVARIS</h1>
    </>
  );
}
