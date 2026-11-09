// Esqueleto mostrado na hora do clique, enquanto o servidor monta a página.
import { LOGO, ICONE } from "./logos";

export default function Carregando() {
  return (
    <>
      <header className="topo">
        <div className="topo-in">
          <span className="marca">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={LOGO} alt="Amel's Conceito" className="marca-logo" width={104} height={40} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ICONE} alt="" className="marca-icone" width={34} height={34} />
          </span>
        </div>
      </header>
      <main className="carregando" aria-busy="true">
        <div className="sk sk-barra" />
        <div className="card card-pad"><div className="sk sk-filtros" /></div>
        <div className="kpis">
          {[0, 1, 2, 3].map((i) => <div key={i} className="card kpi"><div className="sk sk-kpi" /></div>)}
        </div>
        <div className="card card-pad" style={{ marginTop: 16 }}>
          {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="sk sk-linha" />)}
        </div>
      </main>
    </>
  );
}
