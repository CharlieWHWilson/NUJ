import { useEffect } from "react";
import { Link } from "react-router-dom";
import "./Mission.css";
import "./Setup.css";

const Setup = () => {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Set up NUJ";
    return () => { document.title = previousTitle; };
  }, []);

  return (
    <div className="mission-page setup-page">
      <a href="#setup-content" className="mission-skip">Skip to content</a>
      <header className="mission-header mission-container">
        <Link to="/explainer" aria-label="About NUJ" className="text-3xl font-bold tracking-tight">NUJ</Link>
        <nav aria-label="Website navigation">
          <Link to="/explainer" className="mission-text-link">About NUJ</Link>
        </nav>
      </header>

      <main id="setup-content" className="mission-container setup-content">
        <div className="setup-intro">
          <span className="mission-eyebrow">Getting started</span>
          <h1>Set up NUJ</h1>
          <p>Follow these steps to create an account and add your mates.</p>
        </div>

        <section className="setup-section" aria-labelledby="before-starting">
          <h2 id="before-starting">Before you start</h2>
          <p>You need the NUJ app on your iPhone and an email address you can open. You can also create an account on the website.</p>
        </section>

        <section className="setup-section" aria-labelledby="create-account">
          <h2 id="create-account">Create your account</h2>
          <ol className="setup-steps">
            <li>Download and open the NUJ app.</li>
            <li>Tap <strong>Register</strong> if it is not already selected.</li>
            <li>Enter your name and email address. Choose a password and type it again in the box marked <strong>Confirm password</strong>.</li>
            <li>Tap <strong>Create account</strong>. If you are asked to check your email, open the email from NUJ and follow its link. Look in your junk folder if it does not arrive.</li>
            <li>Return to NUJ. If you see the login screen, enter the same email address and password, then tap <strong>Log in</strong>.</li>
          </ol>
          <p>If you see <strong>Continue with Apple</strong>, you can choose it instead of registering with an email address and password. Follow the instructions on your iPhone.</p>
          <p>If you forget your password, tap <strong>Forgot password?</strong> on the login screen. Enter your email address and tap <strong>Send reset link</strong>.</p>
        </section>

        <section className="setup-section" aria-labelledby="first-screen">
          <h2 id="first-screen">Your first check-in</h2>
          <p>After you log in, you may see a large button marked <strong>You good?</strong> Tap it if you want to check in. Your connected mates can then see that you are around.</p>
          <p>After you check in, the app opens the main screen. If you have not added anyone yet, your mates list will be empty.</p>
        </section>

        <section className="setup-section" aria-labelledby="add-mates">
          <h2 id="add-mates">Add a mate</h2>
          <p>Ask your mate for their NUJ code. It is a code they can find in their profile and share with you.</p>
          <ol className="setup-steps">
            <li>On the main screen, tap <strong>Mates</strong>. Tap <strong>Add mate</strong>.</li>
            <li>Tap <strong>Find mate</strong>. Type their code into the box marked <strong>Enter NUJ code</strong>, then tap <strong>Search</strong>.</li>
            <li>Check the name on the screen. If it is the right person, tap <strong>Add mate</strong>.</li>
            <li>Wait for them to accept your request. Their name will appear in your mates list once you are connected.</li>
          </ol>
          <p>If the search does not find your mate, check that you have typed their code correctly. Ask them to send it again if you are unsure.</p>
          <p>If someone sends you a request, open <strong>Mates</strong> on the main screen. Find their name under <strong>Mate requests</strong> and tap <strong>Accept</strong> if you want to connect.</p>
          <p>To share your own code, open <strong>Mates</strong> and tap <strong>Add mate</strong>. Choose <strong>Invite mate</strong>. You can copy the message or share it using WhatsApp.</p>
          <p>Your connected mates can see when you last checked in. Read the <Link to="/privacy">privacy policy</Link> for more about your information.</p>
        </section>

        <section className="setup-section" aria-labelledby="using-nuj">
          <h2 id="using-nuj">Make NUJ easy to use</h2>
          <h3>Set a check-in reminder</h3>
          <ol className="setup-steps">
            <li>On the main screen, tap the person symbol near the top to open your profile.</li>
            <li>Find <strong>Check-in reminder</strong> and turn it on. If your iPhone asks for permission to send notifications, choose <strong>Allow</strong>.</li>
            <li>Choose the time and how often you want a reminder.</li>
            <li>To stop reminders later, return to your profile and turn <strong>Check-in reminder</strong> off.</li>
          </ol>
          <p>A reminder does not check in for you. You choose whether to act on it.</p>
          <h3>Send a NUJ</h3>
          <ol className="setup-steps">
            <li>On the main screen, tap <strong>Mates</strong>, then tap the name of a connected mate.</li>
            <li>Tap <strong>Send NUJ</strong>. If a NUJ is already waiting for them to acknowledge it, wait before sending another.</li>
          </ol>
          <h3>Respond to a NUJ</h3>
          <ol className="setup-steps">
            <li>On the main screen, tap the box showing how many NUJs have been sent to you. Tap the name of the mate who sent one.</li>
            <li>Tap <strong>Acknowledge NUJ</strong> to let them know you have seen it.</li>
          </ol>
        </section>

        <section className="setup-section" aria-labelledby="get-help">
          <h2 id="get-help">Get help</h2>
          <p>Email <a href="mailto:charlie@nuj.social">charlie@nuj.social</a> if you need help. [TO CONFIRM] This is the contact address to publish.</p>
        </section>
      </main>

      <footer className="mission-footer mission-container">
        <p>NUJ</p>
        <nav aria-label="Footer navigation">
          <Link to="/explainer">About NUJ</Link>
          <Link to="/privacy">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
};

export default Setup;
