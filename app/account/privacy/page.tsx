import type {Metadata} from 'next';
import PrivacyCenter from '../../../components/PrivacyCenter';
export const metadata:Metadata={title:'Мои данные — Близко',robots:{index:false,follow:false}};
export default function Page(){return <PrivacyCenter/>;}
