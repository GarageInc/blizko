import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "../../../components/service-pages.css";

import {env} from "cloudflare:workers";
import {appOrigin} from "../../../lib/server/public-catalog";
export const dynamic="force-dynamic";
const services = {
    plumbing: {
        name: "Сантехника",
        title: "Найти сантехника и описать задачу",
        description: "Как заказать сантехнические работы через Близко: что сфотографировать, какие сведения подготовить и как согласовать смету с мастером.",
        intro: "Замена смесителя, установка сантехники или устранение протечки начинаются с понятного описания задачи. В Близко можно выбрать область поиска, посмотреть реальные анкеты и опубликовать заказ.",
        prepare: ["Укажите, какое оборудование требует внимания: смеситель, раковина, унитаз, трубы или другое.", "Опишите симптомы и когда они появились. Если известны марка, модель или размеры детали, добавьте их.", "Подготовьте общий снимок и крупный план проблемного участка без точного адреса и личных документов.", "Сообщите, куплены ли материалы, есть ли доступ к месту работы и когда вам удобно принять мастера."],
        scope: "До выбора мастера уточните, входят ли в предложение диагностика, демонтаж, установка, расходные материалы и выезд. Отдельно обсудите покупку деталей и проверку результата работы.",
        example: "Нужно заменить смеситель на кухне. Новый смеситель куплен, доступ под мойкой свободен. Фото крепления добавлю к заказу. Удобно в будний день после 18:00.",
    },
    electrical: {
        name: "Электрика",
        title: "Найти электрика и согласовать работы",
        description: "Подготовьте заказ электрику: описание неисправности, фотографии, количество точек и желаемое время. Обсудите стоимость и объём работ в Близко.",
        intro: "Для установки светильника, замены розетки или диагностики неисправности важно заранее описать объём работ. Близко помогает передать задачу исполнителям и сохранить согласованную смету в переписке.",
        prepare: ["Перечислите нужные работы и количество розеток, выключателей или светильников.", "Для неисправности опишите наблюдаемые признаки и условия, при которых она возникает. Не разбирайте оборудование ради фотографии.", "Если оборудование уже куплено, укажите модель и приложите фото комплекта и места установки.", "Укажите тип помещения, известные ограничения доступа и удобное время визита."],
        scope: "Уточните, включены ли диагностика, крепления, кабель, расходные материалы и проверка после монтажа. Обсудите дополнительные работы до их начала: первоначальное описание не заменяет осмотр мастера.",
        example: "Нужно установить два потолочных светильника вместо старых. Светильники куплены, фотографии моделей и мест установки приложу. Нужна предварительная смета с выездом и материалами.",
    },
    handyman: {
        name: "Мелкий ремонт",
        title: "Найти мастера для мелкого ремонта",
        description: "Как подготовить заказ на сборку мебели, установку полок и другие небольшие работы: список задач, размеры, фотографии и согласование сметы в Близко.",
        intro: "Несколько небольших задач проще обсудить одним списком: собрать мебель, закрепить полку или отрегулировать дверцу. Подробности помогают мастеру оценить объём и подготовить инструменты.",
        prepare: ["Составьте список работ с количеством предметов и понятным ожидаемым результатом.", "Для мебели укажите модель, размеры и наличие инструкции; для креплений — известный материал стены.", "Сфотографируйте предметы, комплект деталей и место работы, не показывая адрес и личные данные.", "Укажите, какие крепления и материалы уже есть, нужен ли демонтаж и когда удобно выполнить работу."],
        scope: "Согласуйте каждую задачу, крепёж, расходные материалы, выезд и уборку после работы. Если объём изменился, попросите новую смету и подтвердите её до дополнительных работ.",
        example: "Нужно собрать комод по инструкции и повесить две полки. Мебель и крепления для комода в комплекте; крепёж полок нужно подобрать. Фото и размеры добавлю. Удобна суббота днём.",
    },
} as const;
type Category = keyof typeof services;
type Props = { params: Promise<{ category: string }> };
function categoryData(category: string) {
    if (!Object.prototype.hasOwnProperty.call(services, category)) notFound();
    return services[category as Category];
}
export function generateStaticParams() { return Object.keys(services).map(category => ({ category })); }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { category } = await params;
    const service = categoryData(category);
    return {
        title: `${service.name} — как заказать мастера | Близко`,
        description: service.description,
        alternates: { canonical: `/services/${category}` },
        openGraph: { type: "website", locale: "ru_RU", siteName: "Близко", title: `${service.name} — Близко`, description: service.description, url: `/services/${category}` },
        twitter: { card: "summary", title: `${service.name} — Близко`, description: service.description },
    };
}
export default async function ServicePage({ params }: Props) {
    const { category } = await params;
    const service = categoryData(category);
    const origin=appOrigin(env);
    const url = `${origin}/services/${category}`;
    const structuredData = {
        "@context": "https://schema.org",
        "@graph": [
            { "@type": "Service", "@id": `${url}#service`, name: `Поиск мастера: ${service.name.toLocaleLowerCase("ru")}`, serviceType: "Поиск исполнителя и размещение задания", description: service.description, url, provider: { "@type": "Organization", name: "Близко", url: origin } },
            { "@type": "BreadcrumbList", itemListElement: [
                { "@type": "ListItem", position: 1, name: "Близко", item: origin },
                { "@type": "ListItem", position: 2, name: service.name, item: url },
            ] },
        ],
    };
    return <main className="service-page">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
        <nav className="service-navigation" aria-label="Навигация"><Link prefetch={false} className="service-brand" href="/">Близко<span>.</span></Link><Link prefetch={false} href={`/?category=${category}`}>К поиску мастеров →</Link></nav>
        <article>
            <nav className="service-breadcrumbs" aria-label="Хлебные крошки"><Link prefetch={false} href="/">Главная</Link><span aria-hidden="true">/</span><span aria-current="page">{service.name}</span></nav>
            <h1>{service.title}</h1><p className="service-intro">{service.intro}</p>
            <div className="service-actions"><Link prefetch={false} className="primary-button" href={`/?category=${category}&dialog=create`}>Описать задачу</Link><Link prefetch={false} className="outline-button" href={`/?category=${category}`}>Посмотреть мастеров</Link></div>
            <p className="service-availability">Наличие исполнителей зависит от выбранной области и фильтров. Если реальных анкет пока нет, приложение сообщает об этом; отдельный раздел примеров помогает познакомиться с интерфейсом и не принимает заказы.</p>
            <section><h2>Что подготовить перед заказом</h2><ul>{service.prepare.map(item => <li key={item}>{item}</li>)}</ul></section>
            <section><h2>Пример описания задачи</h2><blockquote>{service.example}</blockquote><p className="service-caption">Это пример текста, а не опубликованный заказ.</p></section>
            <section><h2>Как согласовать стоимость</h2><p>{service.scope}</p><p>Универсальной цены на этой странице нет. В смете отдельно указываются работа, материалы и выезд; клиент подтверждает сумму и время. Оплата через сервис сейчас не подключена.</p></section>
            <section><h2>Как проходит заказ в Близко</h2><ol><li>Выберите город и приблизительную область, опишите задачу и желаемое время. Для публикации потребуется вход.</li><li>Добавьте фотографии к созданному заказу. Подходящие исполнители смогут посмотреть их до отклика.</li><li>Сравните реальные отклики, обсудите детали и подтвердите смету выбранного мастера.</li><li>После работы подтвердите завершение или откройте спор. Отзыв доступен заказчику после завершения заказа.</li></ol><p>Точный адрес и личные документы не размещайте в публичном описании или фотографиях. Приблизительная точка на карте не подтверждает квалификацию исполнителя.</p></section>
            <section className="service-other"><h2>Другие услуги</h2><nav aria-label="Категории услуг">{Object.entries(services).filter(([key])=>key!==category).map(([key,item])=><Link prefetch={false} key={key} href={`/services/${key}`}>{item.name} →</Link>)}</nav></section>
        </article>
        <div className="service-bottom"><Link prefetch={false} href={`/?category=${category}&dialog=create`}>Перейти к созданию заказа →</Link><Link prefetch={false} href="/">Открыть Близко</Link></div>
    </main>;
}
