import type {Lang} from './i18n';
export const growthWords:Record<Lang,{more:string;loaded:string;favorites:string;save:string;unsave:string;again:string;priceNote:string;retry:string}>={
 ru:{more:'Показать ещё',loaded:'Загружено',favorites:'Избранное',save:'В избранное',unsave:'Убрать из избранного',again:'Заказать снова',priceNote:'Это новый заказ. Срок и цену согласуйте заново; фотографии и переписка не копируются.',retry:'Повторить загрузку'},
 en:{more:'Load more',loaded:'Loaded',favorites:'Saved',save:'Save professional',unsave:'Remove from saved',again:'Order again',priceNote:'This is a new order. Agree a new time and price; photos and messages are not copied.',retry:'Retry loading'},
 de:{more:'Mehr laden',loaded:'Geladen',favorites:'Favoriten',save:'Merken',unsave:'Nicht mehr merken',again:'Erneut beauftragen',priceNote:'Dies ist ein neuer Auftrag. Termin und Preis neu vereinbaren; Fotos und Nachrichten werden nicht kopiert.',retry:'Erneut laden'},
};
