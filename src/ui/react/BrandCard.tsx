import { Compass } from 'lucide-react';

/** Marke und der ursprüngliche Infokasten mit Bild, Text und Wikipedia-Links. */
export function BrandCard() {
  return (
    <div className="brand group relative inline-flex cursor-default items-center gap-1.5 tracking-[0.02em]">
      <button
        type="button"
        className="flex cursor-default items-center gap-1.5 font-bold text-accent focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-3"
        aria-describedby="portolan-info"
        aria-controls="portolan-info"
      >
        <Compass
          className="logo flex-none text-accent"
          size={18}
          aria-hidden="true"
        />
        portolan
      </button>
      <div
        className="brandcard absolute left-0 top-full z-30 hidden w-[min(470px,calc(100vw-24px))] max-h-[calc(100dvh-58px)] flex-col gap-1.5 overflow-auto rounded-md border border-line bg-panel px-3 pb-3 pt-4 text-justify hyphens-auto text-sm leading-[1.6] font-normal tracking-normal text-text shadow-[0_10px_24px_rgb(0_0_0/0.45)] group-hover:flex group-focus-within:flex"
        id="portolan-info"
      >
        <b className="text-[13px] text-accent">Portolan</b>
        <img
          className="self-center h-[208px] w-auto max-w-full rounded border border-line"
          src="./portolan-chart.jpg"
          width={600}
          height={438}
          alt="Portolankarte von Mittelmeer und Schwarzem Meer, wahrscheinlich Genua, zwischen 1320 und 1350"
        />
        <p>
          Die{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Portolankarte"
            target="_blank"
            rel="noopener"
          >
            <strong>Portolankarte</strong>
          </a>{' '}
          ist ein historischer Typ der{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Seekarte"
            target="_blank"
            rel="noopener"
          >
            Seekarte
          </a>
          . Die frühen Portolankarten umfassten hauptsächlich das{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Mittelmeer"
            target="_blank"
            rel="noopener"
          >
            Mittelmeer
          </a>{' '}
          und das{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Schwarzes_Meer"
            target="_blank"
            rel="noopener"
          >
            Schwarze Meer
          </a>
          . Die Bezeichnung ist von <strong>Portolan</strong> abgeleitet.
          Portolane sind mittelalterliche{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Seebuch"
            target="_blank"
            rel="noopener"
          >
            Seebücher
          </a>{' '}
          des Mittelmeerraums.
        </p>
        <p>
          Die Bezeichnungen <strong>Rumbenkarte</strong> und{' '}
          <strong>Windstrahlenkarte</strong> beziehen sich auf ein besonderes
          Merkmal dieser Karten, die sogenannten <strong>Rumbenlinien</strong>{' '}
          (auch „Windstrahlen“ genannt). Dies sind feine Linien, die die
          Portolankarten in bis zu 32 Richtungen der{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Windrose"
            target="_blank"
            rel="noopener"
          >
            Windrose
          </a>{' '}
          durchziehen und ein orientierendes Liniennetz bilden.
        </p>
        <p>
          Der Begriff <i>Portolan</i> oder <i>Portulan</i> (
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/italienische_Sprache"
            target="_blank"
            rel="noopener"
          >
            italienisch
          </a>{' '}
          portolano) ist von{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/lateinische_Sprache"
            target="_blank"
            rel="noopener"
          >
            lateinisch
          </a>{' '}
          portus „Hafen“ abgeleitet. Portolane sind ursprünglich
          mittelalterliche Bücher mit{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Nautik"
            target="_blank"
            rel="noopener"
          >
            nautischen
          </a>{' '}
          Informationen etwa zu Landmarken, Leuchttürmen, Strömungen und
          Hafenverhältnissen. Sie gehen auf antike Umschiffungsbeschreibungen
          zurück (siehe{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Periplus"
            target="_blank"
            rel="noopener"
          >
            Periplus
          </a>
          ).
        </p>
        <small className="text-[11px] text-muted">
          Abbildung:{' '}
          <a
            className="bluelink"
            href="https://commons.wikimedia.org/wiki/File:Mediterranean_chart_fourteenth_century2.jpg"
            target="_blank"
            rel="noopener"
          >
            Wikimedia Commons
          </a>{' '}
          (gemeinfrei) · Text:{' '}
          <a
            className="bluelink"
            href="https://de.wikipedia.org/wiki/Portolankarte"
            target="_blank"
            rel="noopener"
          >
            Wikipedia
          </a>{' '}
          (CC BY-SA 4.0)
        </small>
      </div>
    </div>
  );
}
