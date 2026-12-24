# Checkout evidence, 25 December 2026

What was seen on live PVR, Cinépolis and Woohoo checkouts around 00:25 IST. Each fee is
one sample, and every fee in the app stays an estimate.

## First-hand

| Where | Seen |
|---|---|
| PVR (King's PVR Pebble Downtown, Faridabad), 2 seats | tickets ₹620 (same as District); taxes and fees ₹103.84 = ₹88 fee + 18% GST, so ₹44 a ticket on ₹310 (14.2% before GST) |
| PVR, same booking | a ₹2 a ticket donation ("Action for 17 SDGs") is added by default, with a Remove link: ₹727.84 asked |
| PVR payment page | "Gift Card" (number and PIN) and a separate "Gyftr" method; not refunded on cancellation |
| Cinépolis City Life Amolik, Faridabad, 2 seats at ₹320 | convenience fee ₹69; "Total inclusive of all taxes ₹709", so ₹34.50 a ticket with GST |
| Cinépolis payment page | "Gift Card" tab: one card only, 16-digit number and 6-digit PIN, after the fee is added |
| Cinépolis payment page | "25% off up to ₹100 using HDFC Times Pixel Cards", confirmed as "You will save 100.0" on ₹709 |
| Woohoo, PVR card | UPI 21% (WOOHOO), debit card 20% (WOOHOODC), credit card or net banking 19% (WOOHOOCCNB); ₹100 to ₹5,000 |
| Woohoo, Cinépolis card | 28% / 27% / 26%, same codes |
| Woohoo PVR terms | several cards in one booking, rest payable another way, usable until the balance is used, valid 12 months, online and offline |
| Woohoo Cinépolis terms | website and app only, movie tickets only, one card per transaction, no cancellation; leftover not stated |
| PVR INOX gift cards | not accepted at the "management properties" below |

A PVR gift card was also used at a PVR cinema counter in November 2026: it paid the whole
bill, tax included. The seat prices in the app already include that tax.

Not accepted at: INOX City Centre, INOX ML Acropolis, INOX Vega Circle (all Siliguri);
INOX West Point Gangtok; INOX Hind Kolkata; INOX NH22 Panchkula; INOX Ambuja City Centre
Raipur; INOX Genesis Bhiwadi; INOX ABS Mall Jorhat; INOX Raj Imperial Surat; INOX Selvam
Square Vellore; INOX Shivpora Srinagar; PVR Opulent Ghaziabad; PVR Kesar Gwalior; PVR Zora
Raipur; PVR INOX KA Mall Jabalpur; PVR VED Transcube Vadodara; PVR Leh; PVR Anjana Agra.
The list is in `lib/data/mediums.ts`, matched by mall and city together.

## Third-party

- Hubble's guide: the counter takes a card once and any leftover lapses. This conflicts with
  Woohoo's terms, so the app says "buy the exact amount".
- Hubble's guide: no convenience fee at the counter. PVR has not confirmed it, so the counter
  route is listed as its own way to book and never sets a headline price.

## Not tested

- Whether a gift card pays any part of the fee or GST, on PVR or Cinépolis (the app assumes not).
- Whether PVR itself says the counter has no booking fee, and whether every seller's PVR card works at a counter.
- Days, monthly limit and minimum for the HDFC Times Pixel offer.
