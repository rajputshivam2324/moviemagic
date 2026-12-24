import s from "@/components/show/show.module.css";
import { RevealWithoutScript } from "@/components/show/reveal-without-script";

const bone = (w: string, h: string) => <span className={s.bone} style={{ width: w, height: h }} />;

export default function Loading() {
  return (
    <>
    <RevealWithoutScript />
    <div data-skeleton data-paper="black" className="min-h-screen pt-2 pb-28 lg:pb-20" role="status" aria-label="Working out the price of this show">
      <div aria-hidden className="wrap grid gap-6 lg:mx-auto lg:max-w-[88rem]">
        <div className={s.board}>
          <div className={`${s.head} mt-11 grid gap-3`}>
            {bone("min(34rem, 80%)", "5rem")}
            {bone("min(20rem, 60%)", "1.5rem")}
            {bone("min(16rem, 50%)", "1.25rem")}
          </div>
          <div className={`${s.seatsArea} grid gap-4`}>
            {bone("14rem", "2.5rem")}
            {bone("100%", "2.75rem")}
            {bone("100%", "min(40rem, 70svh)")}
          </div>
          <div className={`${s.ticketArea} hidden lg:block`}>
            <div data-paper="bone" className={s.ticket}>
              <div className="grid gap-3 p-6">
                {bone("9rem", "1.5rem")}
                {bone("100%", "2.5rem")}
                {bone("100%", "2.5rem")}
              </div>
              <div className={s.cut} />
              <div className="grid gap-3 p-6">
                {bone("5rem", "1.25rem")}
                {bone("70%", "7rem")}
                {bone("100%", "3.5rem")}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
