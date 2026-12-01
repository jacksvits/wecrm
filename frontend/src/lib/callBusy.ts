// Общий флаг «пользователь в видеоконференции»: выставляет ConferenceContext,
// проверяет CallContext перед показом входящего 1-на-1 звонка (иначе два окна
// звонка наложились бы друг на друга). Сервер «занятость» тоже проверяет,
// но клиентский флаг даёт мгновенный отклик без лишнего запроса.

let conferenceBusy = false;

export function setConferenceBusy(busy: boolean) {
  conferenceBusy = busy;
}

export function isConferenceBusy() {
  return conferenceBusy;
}
