import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight, Coffee, UsersRound } from "lucide-react";
import { NUJ_SYMBOLS } from "@/lib/nujSymbols";
import { APP_STORE_URL } from "@/lib/mateInvite";
import "./Mission.css";

const Mission = () => {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "About NUJ";
    return () => { document.title = previousTitle; };
  }, []);

  return (
    <div className="mission-page">
      <a className="mission-skip" href="#mission-content">Skip to content</a>
      <header className="mission-header mission-container">
        <Link to="/" aria-label="NUJ home" className="text-3xl font-bold tracking-tight">NUJ</Link>
        <nav aria-label="Website navigation">
          <a href={APP_STORE_URL} className="mission-button mission-button-small">Get NUJ for iPhone <ArrowRight size={16} aria-hidden="true" /></a>
        </nav>
      </header>

      <main id="mission-content">
        <section className="mission-hero mission-container" aria-labelledby="mission-title">
          <div>
            <span className="mission-symbol bg-secondary text-5xl" aria-hidden="true">{NUJ_SYMBOLS.presence}</span>
            <h1 id="mission-title">Stay connected with your mates.</h1>
            <p className="mission-intro"><strong>Let your mates know you're around, without needing to think of something to say.</strong></p>
            <p>Life gets busy. Even the best friendships can drift when everyone has their own things going on.</p>
            <p>NUJ makes it easy to stay connected. Check in with one tap, see when your mates last checked in and send someone a little nudge when you haven't heard from them.</p>
            <p>No messages to write. No conversations to keep up with. Just a simple way to stay on each other's radar.</p>
            <a className="mission-button" href={APP_STORE_URL}>Download on the App Store <ArrowRight size={18} aria-hidden="true" /></a>
            <p className="mt-3 text-xs text-muted-foreground">Available for iPhone.</p>
            <p className="text-xs text-muted-foreground">You can also create an account online and sign in using the same details in the app.</p>
          </div>
          <div id="how" className="mission-rhythm" aria-labelledby="how-title">
            <h2 id="how-title">How NUJ works</h2>
            <p>Three simple ways to stay connected.</p>
            <div className="mission-rhythm-row"><span className="text-2xl" aria-hidden="true">{NUJ_SYMBOLS.checkIn}</span><div><strong>Check in</strong><p><strong>Let your mates know you're around.</strong></p><p>Tap once to check in. Your check-in is visible to all your connected mates, so they can see you're around without you having to message anyone.</p><p>No explanation or conversation needed.</p></div></div>
            <div className="mission-rhythm-row"><span className="text-2xl" aria-hidden="true">{NUJ_SYMBOLS.presence}</span><div><strong>See who's around</strong><p><strong>Know when your mates last checked in.</strong></p><p>See whether your mates checked in today, yesterday or a few days ago.</p><p>Your connected mates can see your check-in too. It's a simple way for everyone to stay aware of each other without having to ask.</p></div></div>
            <div className="mission-rhythm-row"><span className="text-2xl" aria-hidden="true">{NUJ_SYMBOLS.sendNuj}</span><div><strong>Send a NUJ</strong><p><strong>Let someone know you're thinking of them.</strong></p><p>If a mate has gone quiet, send them a NUJ.</p><p>They'll receive a push notification if they've enabled notifications, letting them know you're still there.</p><p>No message needed. No pressure to reply.</p></div></div>
          </div>
        </section>

        <nav className="mission-audience-nav mission-container" aria-label="Find what NUJ offers you">
          <a href="#mates">For groups of mates <ArrowDown size={16} aria-hidden="true" /></a>
          <a href="#community-groups">For community and support groups <ArrowDown size={16} aria-hidden="true" /></a>
          <a href="#businesses">For businesses and venues <ArrowDown size={16} aria-hidden="true" /></a>
        </nav>

        <section id="why" className="mission-why" aria-labelledby="why-title">
          <div className="mission-container">
            <h2 id="why-title">Stay connected between meet-ups.</h2>
            <p className="mission-section-intro">NUJ isn't about spending more time on your phone. It's about making it easier to stay connected when you're not together.</p>
            <p className="mission-section-intro mt-4">You might meet through work, sport, school, a holiday or a shared interest. You get on well, but once everyone's back to their own routines, keeping in touch can become harder.</p>
            <p className="mission-section-intro mt-4">NUJ gives you a simple way to stay on each other's radar in between.</p>
            <p className="mission-section-intro mt-4">You don't need to start a conversation just to let someone know you're around. And you don't need to wait until you've got something to say to show someone you're thinking of them.</p>
            <p className="mission-section-intro mt-4"><strong>NUJ isn't the friendship. It's the reminder that the friendship is still there.</strong></p>
          </div>
        </section>

        <section className="mission-community mission-container" aria-labelledby="community-title">
          <h2 id="community-title">Who NUJ is for</h2>

          <section id="mates" className="mission-audience" aria-labelledby="mates-title">
            <div>
              <span className="mission-symbol bg-secondary" aria-hidden="true"><UsersRound /></span>
              <h3 id="mates-title">Groups of mates</h3>
              <p>Old mates, team mates, school mates, holiday mates or any group of people who want to keep in touch.</p>
            </div>
            <div>
              <p><strong>Stay connected without the group-chat conversation.</strong></p>
              <p>Create a group and invite your mates to join. Everyone can check in with one tap and see when the others last checked in.</p>
              <p>Send a NUJ to give someone a gentle nudge when they've gone quiet.</p>
              <p>There's no group-chat conversation to keep up with and no pressure to find something to say.</p>
              <p className="mission-audience-value">Just a way to stay connected between the times you see each other, making it easier to get together again.</p>
              <a href={APP_STORE_URL} className="mission-text-link">Get NUJ for iPhone <ArrowRight size={18} aria-hidden="true" /></a>
            </div>
          </section>

          <section id="community-groups" className="mission-audience" aria-labelledby="community-groups-title">
            <div>
              <span className="mission-symbol bg-emerald-50" aria-hidden="true"><UsersRound /></span>
              <h3 id="community-groups-title">Community and support groups</h3>
              <p>If you organise or host a regular group, NUJ gives members a way to stay connected beyond the times you bring everyone together.</p>
            </div>
            <div>
              <p><strong>Keep your group connected between meet-ups.</strong></p>
              <p>Invite members to a shared NUJ group. They can check in, see when others last checked in and send each other a NUJ without needing to start a conversation.</p>
              <p className="mission-audience-value">It's a simple way to maintain the connections people make through your group, even when they're not meeting in person.</p>
              <p>Joining NUJ is entirely optional for members.</p>
              <a href={APP_STORE_URL} className="mission-text-link">Get NUJ for iPhone <ArrowRight size={18} aria-hidden="true" /></a>
            </div>
          </section>

          <section id="businesses" className="mission-audience" aria-labelledby="businesses-title">
            <div>
              <span className="mission-symbol bg-amber-50" aria-hidden="true"><Coffee /></span>
              <h3 id="businesses-title">Businesses and venues</h3>
              <p>Venues where groups of mates can meet.</p>
            </div>
            <div>
              <p><strong>Give groups of mates a reason to meet at your venue.</strong></p>
              <p>NUJ helps people stay connected and encourages them to spend time together in person.</p>
              <p>As a venue partner, you can give groups of mates somewhere to meet and a reason to choose your venue.</p>
              <p className="font-semibold">Promote what's happening</p>
              <p>Let local groups know about events at your venue, whether that's live sport, pub quizzes, comedy nights, live music or something else worth getting together for.</p>
              <p className="font-semibold">Give groups a reason to visit</p>
              <p>Offer something to encourage mates to meet at your venue, such as discounted coffee or a group incentive when they get together.</p>
              <p className="mission-audience-value">Whether you're a pub, café or another place where people meet, NUJ can help bring more people together in the real world.</p>
              <a href="mailto:charlie@nuj.social" className="mission-text-link">Enquire about becoming a venue partner</a>
              <p>Email: <a href="mailto:charlie@nuj.social" className="underline">charlie@nuj.social</a></p>
            </div>
          </section>

        </section>

        <section className="mission-belief" aria-labelledby="belief-title">
          <div className="mission-container">
            <h2 id="belief-title">Get started with NUJ</h2>
            <p><strong>Add your mates. Check in. See who's around. Send a NUJ.</strong></p>
            <p>A little less pressure to message. A little easier to stay connected.</p>
            <div className="mission-start-actions">
              <a href={APP_STORE_URL} className="mission-button">Download on the App Store <ArrowRight size={18} aria-hidden="true" /></a>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">Available for iPhone.</p>
            <p className="text-sm text-muted-foreground">You can also create an account online and use the same account details to sign in to the iPhone app.</p>
            <p className="text-sm text-muted-foreground">Push notifications, including notifications when someone sends you a NUJ, are available through the iPhone app when notifications are enabled.</p>
            <Link to="/auth?mode=register" className="mission-text-link">Create an account online <ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </section>

        <aside className="mission-sources mission-container" aria-label="Disclaimer">
          <p>NUJ is not a mental health service or a treatment for loneliness. If loneliness is affecting your wellbeing, consider talking to someone you trust or a health professional.</p>
        </aside>
      </main>

      <footer className="mission-footer mission-container">
        <p>NUJ</p>
        <nav aria-label="Footer navigation">
          <Link to="/support">Support</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
};

export default Mission;
