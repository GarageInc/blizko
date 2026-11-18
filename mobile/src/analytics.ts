import {randomUUID} from 'expo-crypto';
import {Platform} from 'react-native';
import {createTracker} from '../../lib/analytics/tracker';
import {createPreferences} from '../../lib/client/analytics-preferences';
import {origin} from './config';

const request=(path:string,init?:RequestInit)=>fetch(origin+'/api'+path,{...init,credentials:'omit'});
export const nativeAnalytics=createTracker({request,id:randomUUID});
export const nativePreferences=createPreferences(nativeAnalytics,request);
export const nativeContext=(language:'ru'|'de'|'en')=>({language,device_class:Platform.OS==='ios'?'native_ios' as const:'native_android' as const});
