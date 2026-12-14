# REPLAY
## 1. Подготовка
- [X] T001 Настроить package.json, .gitignore, Dockerfile для Node 24 и постоянного диска.
## 2. База
- [X] T002 Реализовать SQLite, регистрацию, вход, проверку команды и доступ в server.js по data-model.md User.email, User.password, User.role, User.proof, Session.token.
## 3. US1 P1 Получить разбор
Критерий — пройти quickstart.md в трёх профилях от исправления заявки до получения трёх клипов и отзыва.
- [X] T003 [P] [US1] Реализовать в rules.js FR-01–05, SC-04–05, резерв, оплату, сроки, возврат и очистку по data-model.md Order.owner, Order.source, Order.question, Order.coach, Order.state, Order.deadline, Order.until, Order.folder, Order.clips, Order.exercise, Order.feedback.
- [X] T004 [P] [US1] Создать главную, пример и адаптивную тему в public/index.html и public/style.css для FR-02.
- [X] T005 [US1] Подключить кабинеты, согласие, выдачу и обратную связь SC-02–03 в public/app.js и server.js.
## 4. Выпуск
- [X] T006 Описать запуск в README.md, проверить quickstart.md и подготовить бесплатное развёртывание через Dockerfile.
## Зависимости и стратегия
T001 → T002 → (T003 и T004 параллельно для US1) → T005 → T006. MVP ограничен US1. SC-01 исключает тестовые оплаты.






