export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

// Time zones of places where the seasons are the other way round.
const SOUTHERN = new RegExp(
    '^(Australia|Antarctica|America/Argentina)/|/(Asuncion|Auckland|Buenos_Aires|Fiji|Gaborone|Harare|' +
    'Johannesburg|La_Paz|Lima|Lusaka|Maputo|Maseru|Mbabane|Montevideo|Noumea|Santiago|Sao_Paulo|Windhoek)$'
);

// The season to show: the chosen one, or that of the calendar.
export function seasonOf({ season }, date = new Date(), { timeZone } = Intl.DateTimeFormat().resolvedOptions()) {
    if (SEASONS.includes(season)) return season;
    const months = date.getMonth() + (SOUTHERN.test(timeZone) ? 6 : 0);
    return SEASONS[Math.floor((months + 10) % 12 / 3)]; // spring starts in March
}
