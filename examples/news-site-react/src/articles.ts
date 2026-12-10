// Calmnews's articles. They're synthetic: Larkfield and everyone in it are made up.

export interface Article {
  /** The article's ID, which is also its comment thread's key. */
  id: string;
  slug: string;
  title: string;
  standfirst: string;
  section: string;
  publishedAt: string;
  body: string[];
}

export const ARTICLES: Article[] = [
  {
    id: "article-1001",
    slug: "larkfield-library-opens-late",
    title: "Larkfield library will open until 9pm on weekdays from March",
    standfirst:
      "The town council approved longer opening hours after a year-long trial in the reading room.",
    section: "Local",
    publishedAt: "2026-11-28",
    body: [
      "Larkfield's central library will stay open until 9pm from Monday to Friday from the first week of March, the town council decided on Thursday.",
      "The change follows a trial in which the first-floor reading room stayed open late twice a week. Staff counted an average of 140 visitors after 6pm on trial evenings, most of them students and people coming straight from work.",
      "The extra hours will be covered by two new part-time posts and volunteers from the Friends of Larkfield Library, who already run the Saturday homework club.",
      "Councillors also agreed to keep the ground-floor café open until 8pm on the same evenings.",
    ],
  },
  {
    id: "article-1002",
    slug: "river-path-bridge-repairs",
    title: "River path footbridge to close for six weeks of repairs",
    standfirst: "Walkers and cyclists will be diverted over Mill Lane while the deck is replaced.",
    section: "Transport",
    publishedAt: "2026-12-02",
    body: [
      "The wooden footbridge that carries the river path over the Lark will close on 12 January while contractors replace its deck and handrails.",
      "The bridge, built in 1987, is used by around 900 people a day according to the council's counters. A signed diversion will take walkers and cyclists along Mill Lane, adding about ten minutes to the route between the station and the leisure centre.",
      "Engineers found rot in several of the deck boards during a routine inspection in the autumn. The new deck will be made from recycled composite boards, which the council says need less maintenance.",
    ],
  },
  {
    id: "article-1003",
    slug: "allotment-society-harvest-show",
    title: "Record entries at the allotment society's winter harvest show",
    standfirst: "A 41-kilogram pumpkin took the top prize, ahead of a strong field of leeks.",
    section: "Community",
    publishedAt: "2026-12-06",
    body: [
      "The Larkfield Allotment Society's winter harvest show drew 214 entries on Saturday, its most since the show began in 1952.",
      "First prize in the heaviest-vegetable class went to a 41-kilogram pumpkin grown on plot 17. The judges also singled out the leek class, which they called the closest-fought in years.",
      "The society has 12 plots free for the new season and is taking applications at the library until the end of January.",
    ],
  },
];

export const findArticle = (slug: string): Article | undefined =>
  ARTICLES.find((article) => article.slug === slug);
