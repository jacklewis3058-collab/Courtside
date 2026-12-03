import Image from 'next/image';
import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div>
        <Image src="/courtside-logo.png" alt="" width={34} height={34} />
        <span><strong>Courtside</strong> helps fans find the best college basketball game to watch.</span>
      </div>
      <nav aria-label="Website information">
        <Link href="/about">About Us</Link>
        <Link href="/contact">Contact Us</Link>
        <Link href="/privacy">Privacy Policy</Link>
        <Link href="/terms">Terms of Service</Link>
      </nav>
      <p>© {new Date().getFullYear()} Courtside. Not affiliated with the NCAA, ESPN, Google, or any team or conference.</p>
    </footer>
  );
}
