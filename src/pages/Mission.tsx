import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight, Coffee, UsersRound } from "lucide-react";
import { NUJ_SYMBOLS } from "@/lib/nujSymbols";
import { APP_STORE_URL } from "@/lib/mateInvite";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import "./Mission.css";

const RhythmItem = ({ symbol, title, summary, details, iconClass }: {
  symbol: string;
  title: string;
  summary: string;
  details: string[];
  iconClass: string;
}) => (
  <div className="mission-rhythm-row">
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={`mission-rhythm-icon ${iconClass}`} aria-label={`More about ${title}`}>
          <span aria-hidden="true">{symbol}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="mission-rhythm-popover">
        <div className="space-y-2">
          <h3 className="font-semibold">{summary}</h3>
          {details.map((detail) => <p key={detail}>{detail}</p>)}
        </div>
      </PopoverContent>
    </Popover>
    <strong>{title}</strong>
  </div>
);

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
          <Link to="/setup" className="mission-text-link">Setup guide</Link>
          <a href={APP_STORE_URL} className="mission-button mission-button-small">Get NUJ for iPhone <ArrowRight size={16} aria-hidden="true" /></a>
        </nav>
      </header>

      <main id="mission-content">
        <section className="mission-hero mission-container" aria-labelledby="mission-title">
          <div className="mission-hero-copy">
            <span className="mission-symbol bg-secondary text-5xl" aria-hidden="true">{NUJ_SYMBOLS.presence}</span>
            <h1 id="mission-title">Stay connected with your mates.</h1>
            <p className="mission-intro"><strong>Let your mates know you're around, without needing to think of something to say.</strong></p>
            <p>Life gets busy. Even the best friendships can drift when everyone has their own things going on.</p>
            <p>NUJ makes it easy to stay connected. Check in with one tap, see when your mates last checked in and send someone a little nudge when you haven't heard from them.</p>
            <p>No messages to write. No conversations to keep up with. Just a simple way to stay on each other's radar.</p>
            <a className="mission-button" href={APP_STORE_URL}>Download on the App Store <ArrowRight size={18} aria-hidden="true" /></a>
            <p className="mission-hero-account text-xs text-muted-foreground">You can also create an account online and sign in using the same details in the app.</p>
          </div>
          <div id="how" className="mission-rhythm" aria-labelledby="how-title">
            <h2 id="how-title">How NUJ works</h2>
            <p>Three simple ways to stay connected.</p>
            <RhythmItem
              symbol={NUJ_SYMBOLS.checkIn}
              title="Check in"
              summary="Let your mates know you're around."
              details={[
                "Tap once to check in. Your check-in is visible to all your connected mates, so they can see you're around without you having to message anyone.",
                "No explanation or conversation needed.",
              ]}
              iconClass="mission-rhythm-icon-check-in"
            />
            <RhythmItem
              symbol={NUJ_SYMBOLS.presence}
              title="See who's around"
              summary="Know when your mates last checked in."
              details={[
                "See whether your mates checked in today, yesterday or a few days ago.",
                "Your connected mates can see your check-in too. It's a simple way for everyone to stay aware of each other without having to ask.",
              ]}
              iconClass="mission-rhythm-icon-presence"
            />
            <RhythmItem
              symbol={NUJ_SYMBOLS.sendNuj}
              title="Send a NUJ"
              summary="Let someone know you're thinking of them."
              details={[
                "If a mate has gone quiet, send them a NUJ.",
                "They'll receive a push notification if they've enabled notifications, letting them know you're still there.",
                "No message needed. No pressure to reply.",
              ]}
              iconClass="mission-rhythm-icon-send-nuj"
            />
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
              <p className="mission-audience-description">Old mates, team mates, school mates, holiday mates or any group of people who want to keep in touch.</p>
              <a href={APP_STORE_URL} className="mission-text-link">Get NUJ for iPhone <ArrowRight size={18} aria-hidden="true" /></a>
            </div>
            <div>
              <p><strong>Stay connected without the group-chat conversation.</strong></p>
              <p>Create a group and invite your mates to join. Everyone can check in with one tap and see when the others last checked in.</p>
              <p>Send a NUJ to give someone a gentle nudge when they've gone quiet.</p>
              <p>There's no group-chat conversation to keep up with and no pressure to find something to say.</p>
              <p className="mission-audience-value">Just a way to stay connected between the times you see each other, making it easier to get together again.</p>
            </div>
          </section>

          <section id="community-groups" className="mission-audience" aria-labelledby="community-groups-title">
            <div>
              <span className="mission-symbol bg-emerald-50" aria-hidden="true"><UsersRound /></span>
              <h3 id="community-groups-title">Community and support groups</h3>
              <p className="mission-audience-description">If you organise or host a regular group, NUJ gives members a way to stay connected beyond the times you bring everyone together.</p>
              <a href={APP_STORE_URL} className="mission-text-link">Get NUJ for iPhone <ArrowRight size={18} aria-hidden="true" /></a>
            </div>
            <div>
              <p><strong>Keep your group connected between meet-ups.</strong></p>
              <p>Invite members to a shared NUJ group. They can check in, see when others last checked in and send each other a NUJ without needing to start a conversation.</p>
              <p className="mission-audience-value">It's a simple way to maintain the connections people make through your group, even when they're not meeting in person.</p>
            </div>
          </section>

          <section id="businesses" className="mission-audience" aria-labelledby="businesses-title">
            <div>
              <span className="mission-symbol bg-amber-50" aria-hidden="true"><Coffee /></span>
              <h3 id="businesses-title">Businesses and venues</h3>
              <p className="mission-audience-description">Venues where groups of mates can meet.</p>
              <a href="mailto:charlie@nuj.social" className="mission-text-link">Become a venue partner</a>
            </div>
            <div>
              <p className="font-semibold">Give groups a reason to meet at yours</p>
              <p>NUJ helps people stay connected and encourages them to spend time together in person. Give groups a reason to visit by offering something to encourage mates to meet at your venue, such as discounted coffee or a group incentive when they get together.</p>
              <p className="font-semibold">Promote What's happening</p>
              <p>Let local groups know about events at your venue, whether that's live sport, pub quizzes, comedy nights, live music or something else worth getting together for.</p>
              <p className="mission-audience-value">If you're a place where people meet, NUJ can help bring more people to you.</p>
              <p>Email: <a href="mailto:charlie@nuj.social" className="underline">charlie@nuj.social</a></p>
            </div>
          </section>

        </section>

        <section className="mission-belief" aria-labelledby="belief-title">
          <div className="mission-container">
            <h2 id="belief-title">Get started with NUJ</h2>
            <p><strong>Add your mates. Check in. See who's around. Send a NUJ.</strong></p>
            <div className="mission-start-actions">
              <a href={APP_STORE_URL} className="mission-button">Download on the App Store <ArrowRight size={18} aria-hidden="true" /></a>
            </div>
            <p className="mission-app-account text-sm text-muted-foreground">You can also create an account online and use the same account details to sign in to the iPhone app.</p>
            <p className="text-sm text-muted-foreground">Push notifications, including notifications when someone sends you a NUJ, are available through the iPhone app when notifications are enabled.</p>
            <Link to="/auth?mode=register" className="mission-text-link">Create an account online <ArrowRight size={18} aria-hidden="true" /></Link>
            <Link to="/setup" className="mission-text-link">Read the setup guide <ArrowRight size={18} aria-hidden="true" /></Link>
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
