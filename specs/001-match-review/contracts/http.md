# HTTP
JSON одного origin. POST /api/register, /api/login принимают email и password, устанавливают cookie. POST /api/logout завершает сессию.
GET /api/me возвращает пользователя и доступные заказы, команде также список тренеров.
POST /api/orders создаёт заявку. POST /api/orders/:id принимает action и поля перехода из data-model.md. POST /api/verify подтверждает профиль тренера по id.
Поля подтверждения checked, accept, voice1, voice2, voice3 и confirmed принимают только логическое значение true.
Успех 200 JSON, ошибки {error} 400 для данных, 401 для входа, 403 для чужой роли, 409 для конфликта, 429 при превышении лимита. GET /health для проверки запуска.
