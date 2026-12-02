import React from 'react';
import { ArrowRight, ArrowUpRight, Check, CircleHelp, Layers, Link2, LoaderCircle, Plus } from 'lucide-react';

const teaserBlocks = [['T', 'Heading'], ['▧', 'Image'], ['≡', 'Text'], ['⊞', 'Features']];

export default function ImportScreen({ url, onUrlChange, onSubmit, isCrawling, error }) {
  return (
    <div className="home">
      <header className="topbar">
        <a className="brand">
          <span className="brand-mark"><Layers size={18}/></span> stack<span className="dot">.</span>
        </a>
        <nav>
          <span>WordPress to React</span>
          <a href="#workspace">How it works <ArrowUpRight size={14}/></a>
          <span className="beta">BETA <i/></span>
        </nav>
        <button className="icon"><CircleHelp size={18}/></button>
      </header>
      <main className="home-main">
        <div className="eyebrow"><i/> YOUR SITE, A FRESH START</div>
        <h1>Your website,<br/><span>in a whole new stack.</span></h1>
        <p className="home-copy">Turn any WordPress website into a React project you can actually make your own. Paste a link; we’ll take it from there.</p>
        <form className="url-form" onSubmit={onSubmit}>
          <Link2 size={18}/>
          <input
            aria-label="WordPress website URL"
            placeholder="Paste your WordPress website URL"
            value={url}
            onChange={event => onUrlChange(event.target.value)}
            disabled={isCrawling}
          />
          <button disabled={isCrawling}>
            {isCrawling ? <><LoaderCircle className="spin" size={16}/> Scanning…</> : <>Convert website <ArrowRight size={16}/></>}
          </button>
        </form>
        {error && <div className="error">{error}</div>}
        <div className="trust">
          <span><Check/> No WordPress login needed</span>
          <span><Check/> Export a real React project</span>
          <span><Check/> Design with drag and drop</span>
        </div>
        {isCrawling && <p className="crawl-note"><LoaderCircle className="spin"/> Visiting public pages and collecting styles and images…</p>}
        <section className="teaser" id="workspace">
          <div className="teaser-caption"><span>THE WORKSPACE</span><span>01 — 03</span></div>
          <div className="teaser-ui">
            <aside>
              <div className="teaser-tabs">BLOCKS <span>SETTINGS</span></div>
              {teaserBlocks.map(([symbol, name]) => (
                <div className="teaser-row" key={name}><b>{symbol}</b>{name}<Plus size={13}/></div>
              ))}
            </aside>
            <div className="teaser-preview">
              <div className="mini-bar">
                <span>⌘ &nbsp; Untitled project</span>
                <span>Desktop &nbsp; · &nbsp; Save</span>
              </div>
              <div className="mini-content">
                <small>A LITTLE MORE YOU</small>
                <div>Made for the<br/>next chapter<span>.</span></div>
                <p>Everything you’ve built, with room to grow.</p>
                <button>Explore the new site&nbsp; →</button>
                <div className="mini-art"/>
              </div>
            </div>
          </div>
        </section>
        <footer className="home-footer">
          <span>Thoughtful tools for the open web.</span>
          <span>DESIGNED TO START SOMEWHERE <ArrowUpRight/></span>
        </footer>
      </main>
    </div>
  );
}
