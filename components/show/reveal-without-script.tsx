/**
 * A route with loading.tsx streams its page into a hidden block that a script
 * moves into place. Without script, show that block where the page belongs.
 */
export function RevealWithoutScript() {
  return (
    <noscript>
      <style>{`@layer theme { body > div[hidden][id^="S:"] { display: block !important } }
body > main { flex: 0 0 auto } body > div[id^="S:"] { order: 1 } body > footer { order: 2 }
[data-skeleton] { display: none }`}</style>
    </noscript>
  );
}
