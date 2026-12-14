# Модель
User.email уникален в нижнем регистре. User.password от 10 до 128 символов, хранится только хеш с солью. User.role player, team или coach. User.proof для допуска содержит Steam, FACEIT, часы ≥4000 и уровень 10.
Session.token хранится как хеш, срок семь суток.
Order.owner идентификатор игрока. Order.source ссылка HTTPS на папку drive.google.com до удаления. Order.question один вопрос до 500 символов. Order.coach один проверенный тренер после резерва.
Order.state проходит pending → revise → pending или offer → paid → delivered. Из paid возможны blocked → paid по согласию, из delivered возможна repair → delivered. Отмена или возврат ведёт в refunded. Истечение хранения ведёт в expired. Order.deadline сначала оплата +24 часа, перенос только по согласию. Order.until последняя выдача +14 дней с продлением на исправление.
Order.folder отдельная папка Google Диска. Order.clips три разных имени файлов с подтверждением озвучки каждого. Order.exercise действие, ситуация и самопроверка на пять матчей.
Order.feedback ответ, число применений 0–5 и пример.
