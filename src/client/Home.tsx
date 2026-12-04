import { useState } from "react";
import { navigate } from "./App";
import { Logo } from "./Logo";
import { MAP_LIST } from "../shared/maps";

function newRoomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
}

export default function Home() {
  const [code, setCode] = useState("");

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = code.trim();
    const fromLink = raw.match(/room\/([a-z0-9]{4,12})/i);
    const id = (fromLink ? fromLink[1] : raw).toLowerCase();
    if (/^[a-z0-9]{4,12}$/.test(id)) navigate(`/room/${id}`);
  };

  return (
    <div className="home">
      <header className="home-header">
        <Logo size={40} />
      </header>
      <main className="home-main">
        <section className="hero">
          <h1>
            Buy cities. Build hotels. <span className="grad">Bankrupt your friends.</span>
          </h1>
          <p className="muted">A free online property-trading board game. No sign-up, no download. Create a room and send the link.</p>
          <div className="hero-actions">
            <button className="btn btn-primary btn-lg" onClick={() => navigate(`/room/${newRoomId()}`)}>
              Create a room
            </button>
            <form className="join-form" onSubmit={join}>
              <input
                className="input"
                placeholder="Room code or link"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                aria-label="Room code or link"
              />
              <button className="btn" type="submit" disabled={!code.trim()}>
                Join
              </button>
            </form>
          </div>
        </section>

        <section className="how card">
          <h2>How to play</h2>
          <ol>
            <li>Everyone starts with the same cash. Roll the dice and move around the board.</li>
            <li>Land on a free city, airport or utility to buy it. Others pay you rent when they land there.</li>
            <li>Own every city of a country to build houses, then hotels. Rent goes way up.</li>
            <li>Rolled doubles? Roll again. Three doubles in a row sends you to jail.</li>
            <li>Trade with other players, mortgage when you're short, and bid in auctions.</li>
            <li>Last player standing wins.</li>
          </ol>
        </section>

        <section className="maps-preview">
          <h2>Boards</h2>
          <div className="maps-grid">
            {MAP_LIST.map((m) => (
              <div key={m.id} className="card map-card-static">
                <div className="map-swatches">
                  {m.groups.map((g) => (
                    <span key={g.id} style={{ background: g.color }} title={g.name} />
                  ))}
                </div>
                <strong>{m.name}</strong>
                <span className="muted small">
                  {m.tiles.length} tiles · {m.description}
                </span>
              </div>
            ))}
          </div>
        </section>
      </main>
      <footer className="home-footer muted small">
        Orchid.io · made for playing with friends · Flag emojis by{" "}
        <a href="https://github.com/twitter/twemoji" target="_blank" rel="noreferrer">
          Twemoji
        </a>{" "}
        (CC-BY 4.0)
      </footer>
    </div>
  );
}
