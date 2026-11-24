import { redirect } from "next/navigation";
import { destinationFor, readUser } from "../../lib/session";
import { LoginForm } from "./login-form";

function RoadScene() {
  return (
    <>
    <svg
      className="gate-scene gate-scene-wide"
      viewBox="0 0 900 1000"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <rect width="900" height="1000" fill="#C2410C" />
      <circle cx="630" cy="190" r="58" fill="#FFC928" />
      <path
        d="M0 420C140 360 240 500 400 430C560 360 680 300 900 390V1000H0Z"
        fill="#9A3412"
      />
      <path
        d="M0 620C90 560 150 430 240 470C330 510 360 360 460 400C560 440 600 330 700 410C790 480 840 390 900 450V1000H0Z"
        fill="#171717"
      />
      <path
        d="M300 1000C370 800 430 700 520 600C560 560 590 640 650 1000Z"
        fill="#231C18"
      />
      <path
        d="M455 980C500 820 530 730 560 650"
        fill="none"
        stroke="#FFC928"
        strokeWidth="6"
        strokeDasharray="18 16"
        strokeLinecap="round"
      />
    </svg>
    <svg
      className="gate-scene gate-scene-band"
      viewBox="0 0 800 220"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width="800" height="220" fill="#C2410C" />
      <circle cx="620" cy="58" r="22" fill="#FFC928" />
      <path
        d="M0 120C140 90 220 150 360 118C520 84 640 100 800 90V220H0Z"
        fill="#9A3412"
      />
      <path
        d="M0 160C120 130 200 150 320 140C460 128 560 150 800 136V220H0Z"
        fill="#171717"
      />
      <path d="M340 220C390 160 430 150 470 220Z" fill="#231C18" />
      <path
        d="M404 214C418 180 430 168 442 150"
        fill="none"
        stroke="#FFC928"
        strokeWidth="4"
        strokeDasharray="8 7"
        strokeLinecap="round"
      />
    </svg>
    </>
  );
}

export const dynamic = "force-dynamic";

export const metadata = {
  title: "تسجيل الدخول",
};

export default async function LoginPage() {
  const user = await readUser();
  if (user) {
    redirect(destinationFor(user));
  }
  return (
    <main className="gate">
      <section className="gate-auth" aria-labelledby="login-title">
        <p className="gate-word" dir="ltr">
          <span>DELIVERY</span>
          <b>BRO</b>
        </p>
        <h1 id="login-title">دخول الموظفين</h1>
        <p className="gate-lede">
          حسابات الشركة فقط. ادخل برقم الهاتف الذي سجّله المدير.
        </p>
        <LoginForm />
      </section>
      <section className="gate-visual" aria-label="طريق التوصيل">
        <RoadScene />
      </section>
    </main>
  );
}
