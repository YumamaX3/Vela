import Link from "next/link";
import styles from "./landing.module.css";
import InstallCommand from "./InstallCommand";

const features = [
  ["01", "One endpoint", "Connect your tools to an OpenAI-compatible API and route requests through Vela."],
  ["02", "Flexible routing", "Configure model combinations and fallback rules for your providers."],
  ["03", "Credentials in one place", "Manage provider accounts, OAuth connections, and API keys from the dashboard."],
  ["04", "See your usage", "Explore request activity, token usage, and costs across your connections."],
  ["05", "Works with your tools", "Connect compatible clients, including Claude Code, Codex, Cline, and Cursor."],
  ["06", "Built for control", "Set key permissions and limits, and keep an eye on gateway health."],
];

export default function LandingPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/" className={styles.brand}><span className={`vela-mark ${styles.mark}`} aria-hidden="true" />Vela</Link>
          <div className={styles.navLinks}><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="https://github.com/YumamaX3/Vela#readme">Documentation</a></div>
          <Link href="/dashboard" className={styles.navButton}>Open dashboard <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>
      <main>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><span /> YOUR AI GATEWAY</p>
            <h1>One clear path<br /><em>to your AI.</em></h1>
            <p className={styles.intro}>Bring your providers, models, and tools together behind one endpoint. Vela gives you a calmer way to connect, route, and understand your AI traffic.</p>
            <div className={styles.actions}><Link className={styles.primary} href="/dashboard">Open dashboard <span aria-hidden="true">→</span></Link><a className={styles.secondary} href="https://github.com/YumamaX3/Vela#readme">Explore documentation <span aria-hidden="true">↗</span></a></div>
            <p className={styles.heroNote}>OPEN SOURCE <span>·</span> OPENAI-COMPATIBLE <span>·</span> SELF-HOSTED</p>
          </div>
          <div className={styles.heroArt} aria-hidden="true"><div className={styles.orbit} /><div className={styles.wings} /><div className={styles.artCaption}><span>ONE ENDPOINT</span><strong>Many possibilities.</strong></div></div>
        </section>
        <section className={styles.flowSection} id="how-it-works">
          <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>A SIMPLER FLOW</p><h2>Everything finds its way.</h2></div><p>Keep your favorite tools and providers. Vela brings the connections together.</p></div>
          <div className={styles.flow}>
            <article><span>01 / CONNECT</span><h3>Your tools</h3><p>Point compatible clients and SDKs to your Vela endpoint.</p></article>
            <article><span>02 / ROUTE</span><h3>Vela gateway</h3><p>Choose models, manage access, and configure fallback behavior.</p></article>
            <article><span>03 / RESPOND</span><h3>Your providers</h3><p>Send requests to the provider connections you have configured.</p></article>
          </div>
        </section>
        <section className={styles.features} id="features"><div className={styles.sectionHeading}><div><p className={styles.eyebrow}>MADE FOR CLARITY</p><h2>More room to build.</h2></div><p>The essentials for managing AI connections, gathered in one place.</p></div><div className={styles.featureGrid}>{features.map(([number, title, description]) => <article key={number}><span>{number}</span><h3>{title}</h3><p>{description}</p></article>)}</div></section>
        <section className={styles.cta}><div><p className={styles.eyebrow}>READY WHEN YOU ARE</p><h2>Make space for<br />what comes next.</h2><p>Install the CLI, connect a provider, and start building.</p><InstallCommand /><div className={styles.actions}><Link href="/dashboard" className={styles.primary}>Open dashboard <span aria-hidden="true">→</span></Link><a href="https://github.com/YumamaX3/Vela#readme" className={styles.secondary}>Setup guide <span aria-hidden="true">↗</span></a></div></div></section>
      </main>
      <footer className={styles.footer}><div className={styles.brand}><span className={`vela-mark ${styles.mark}`} aria-hidden="true" />Vela</div><p>One gateway. A clearer view.</p><div><a href="https://github.com/YumamaX3/Vela">GitHub</a><a href="https://github.com/YumamaX3/Vela#readme">Documentation</a><a href="https://github.com/YumamaX3/Vela/blob/main/LICENSE">License</a></div></footer>
    </div>
  );
}


