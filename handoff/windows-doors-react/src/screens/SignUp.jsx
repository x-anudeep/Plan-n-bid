// Sign up — work email only — converted from screens/SignUpSimple-exag-gz2l.dc.html
// Logic: the Component class below (state, handlers, renderVals). Markup: the JSX returned by SignUp().
import { Fragment } from 'react';
import { DCLogic, useScreen, s, nf, on, fn, arr, noop, css, hrefOf, srcOf, selRef } from '../runtime.js';

const CSS = "\nbody{margin:0}\n.pnb{--paper:#1A1A18;--card:#232320;--plan:#20201D;--ink:#E8E6DA;--ink2:#B5B3A8;--rule:#3E3E3A;--brand:#2E6B57;--orange:#FF8A2A;--oink:#FFA864;--green:#86B29B;--sel:#5C9DFF}\n.pnb.light{--paper:#EAE8DC;--card:#F3F1E8;--plan:#F5F3EB;--ink:#282828;--ink2:#5F5E59;--rule:#B3B3AF;--brand:#173B31;--orange:#FF7805;--oink:#A34A00;--green:#557D68;--sel:#1F5FD6}\n.pnb{min-height:100vh;display:flex;flex-direction:column;font-family:'Instrument Sans',system-ui,sans-serif;font-size:15px;line-height:1.55;color:var(--ink);background-color:var(--paper);background-image:linear-gradient(color-mix(in srgb,var(--ink) 5%,transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in srgb,var(--ink) 5%,transparent) 1px,transparent 1px);background-size:120px 120px}\n.pnb a{color:var(--sel)}\n.pnb :focus-visible{outline:2px solid var(--orange);outline-offset:2px}\n.disp{font-family:Archivo,sans-serif;font-stretch:87.5%;font-weight:680;letter-spacing:-.03em;line-height:.94;margin:0}\n.ink2{color:var(--ink2)}\n.small{font-size:13px}\n.btn{font:600 15px 'Instrument Sans',sans-serif;padding:11px 18px;border-radius:2px;border:1px solid var(--rule);background:var(--card);color:var(--ink);cursor:pointer;min-height:48px;width:100%;box-sizing:border-box}\n.btn-p{background:var(--brand);border-color:var(--brand);color:#FFFFFF}\n.btn-off{opacity:.45;cursor:not-allowed}\n.btn-t{font:500 14px 'Instrument Sans',sans-serif;background:none;border:0;padding:10px 4px;color:var(--ink);text-decoration:underline;text-underline-offset:3px;cursor:pointer;min-height:44px}\ninput{font:400 16px 'Instrument Sans',sans-serif;color:var(--ink);background:var(--plan);border:1px solid var(--rule);border-radius:2px;padding:12px 14px;min-height:50px;width:100%;box-sizing:border-box}\ninput.bad{border:1px dashed var(--oink)}\n";

class Component extends DCLogic {
renderVals() {
const s = this.state || {};
const email = s.email ?? '';
const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
const free = /@(gmail|yahoo|outlook|hotmail|icloud)\./i.test(email);
const touched = email.length > 0;
const ok = valid && !free;
return {
themeCls: (this.props.theme ?? 'dark') === 'light' ? 'light' : '',
email, setEmail: (e) => this.setState({ email: e.target.value }),
cls: touched && !ok ? 'bad' : '',
showHint: touched && !ok,
hint: !valid ? 'Enter an email like you@company.com.' : 'Use your company email, not a personal one.',
ok, notOk: !ok,
form: !s.sent, sent: !!s.sent,
go: () => this.setState({ sent: true }),
back: () => this.setState({ sent: false })
};
}
}

const DEFAULTS = {"theme":"dark"};

export default function SignUp({ theme }) {
  const v = useScreen("SignUp", Component, DEFAULTS, theme);
  return (
    <>
      <style>{CSS}</style>
      {"\n"}{"\n"}<div className={`pnb ${s(v?.themeCls)}`}>{"\n"}<header style={css("display: flex; align-items: center; gap: 10px; padding: 0 40px; min-height: 64px; border-bottom: 1px solid var(--rule)")}>{"\n"}<svg width={"22"} height={"24"} viewBox={"0 0 22 24"} aria-hidden={"true"}><path d={"M11 1 L20.5 6.2 L11 11.4 L1.5 6.2 Z"} fill={"#FF7805"} /><path d={"M1 7.6 L10.3 12.8 V23 L1 17.8 Z"} fill={"#FF7805"} /><path d={"M21 7.6 L11.7 12.8 V23 L21 17.8 Z"} fill={"#FF7805"} /></svg><span style={css("font-weight: 700; font-size: 16px")}>{"qBotica"}</span><span style={css("width: 1px; height: 20px; background: var(--rule)")} /><span style={css("font-family: Archivo, sans-serif; font-stretch: 87.5%; font-weight: 700; font-size: 16px")}>{"PLAN N BID"}</span>{"\n"}</header>{"\n"}<main style={css("flex: 1 1 auto; display: flex; align-items: center; justify-content: center; padding: 48px 24px")}>{"\n"}<section style={css("width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 20px")}>{"\n"}{v?.form ? <>{"\n"}<h1 className={"disp"} style={css("font-size: 48px")}>{"Get started with your work email."}</h1>{"\n"}<div style={css("display: flex; flex-direction: column; gap: 6px")}>{"\n"}<label htmlFor={"email"} style={css("font-size: 14px; font-weight: 500")}>{"Work email"}</label>{"\n"}<input id={"email"} type={"email"} className={nf(v?.cls)} value={s(v?.email)} onChange={fn(v?.setEmail)} placeholder={"you@company.com"} autoComplete={"email"} />{"\n"}{v?.showHint ? <><span className={"small"} style={css("color: var(--oink)")}>{s(v?.hint)}</span></> : null}{"\n"}</div>{"\n"}{v?.ok ? <><button className={"btn btn-p"} onClick={fn(v?.go)}>{"Continue"}</button></> : null}{"\n"}{v?.notOk ? <><button className={"btn btn-p btn-off"} aria-disabled={"true"}>{"Continue"}</button></> : null}{"\n"}<p className={"ink2 small"} style={css("margin: 0; text-align: center")}>{"Already have a workspace? "}<a href={hrefOf("SignIn.dc.html")}>{"Sign in"}</a></p>{"\n"}</> : null}{"\n"}{v?.sent ? <>{"\n"}<h1 className={"disp"} style={css("font-size: 48px")}>{"Check your email."}</h1>{"\n"}<p style={css("margin: 0; font-size: 16px")}>{"We sent a sign-in link to "}<b>{s(v?.email)}</b>{". Open it on this device to continue."}</p>{"\n"}<p className={"ink2 small"} style={css("margin: 0")}>{"Nothing yet? Check spam, or "}<button className={"btn-t"} style={css("min-height: 0; padding: 0")}>{"send it again"}</button>{"."}</p>{"\n"}<button className={"btn-t"} onClick={fn(v?.back)} style={css("align-self: flex-start")}>{"Use a different email"}</button>{"\n"}</> : null}{"\n"}</section>{"\n"}</main>{"\n"}</div>{"\n"}
    </>
  );
}
