import Link from "next/link";
import type { Metadata } from 'next';
export const metadata:Metadata={title:'Подписка на письма — Близко',robots:{index:false,follow:false},referrer:'no-referrer',alternates:{canonical:null}};
export default function SubscriptionLayout({children}:{children:React.ReactNode}){return <main style={{maxWidth:680,margin:'0 auto',padding:'32px max(20px, env(safe-area-inset-left)) calc(32px + env(safe-area-inset-bottom))'}}><Link prefetch={false} href="/">← Близко</Link>{children}</main>;}
