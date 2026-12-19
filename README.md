# Orion Bank

Orion is a demo digital banking platform with customer, admin, and officer portals, a .NET backend, and a Python AI support service.

> This project is for demonstration and learning purposes. Any sample banking policies, products, rates, fees, and customer data are fictional.

## Project structure

- `frontend/` — Next.js and React web application.
- `backend/BankingAPI/` — ASP.NET Core Web API.
- `ai-service/` — FastAPI service for AI-powered support and document retrieval.

## Tech stack

- **Frontend:** Next.js, React, TypeScript, Tailwind CSS.
- **Backend:** .NET 10, ASP.NET Core, Entity Framework Core.
- **Database:** PostgreSQL.
- **AI service:** Python, FastAPI, Sentence Transformers, and FAISS.
- **File storage:** Amazon S3.

## Running locally

### Frontend

```bash
cd frontend
npm install
npm run dev
```

### Backend

```bash
cd backend/BankingAPI
dotnet restore
dotnet run
```

### AI service

```bash
cd ai-service
python -m venv .venv
```

Activate the virtual environment, then install dependencies and start the service:

```bash
pip install -r requirements.txt
uvicorn main:app --reload
```

Configure the required environment variables and service connections before running the application. Do not commit passwords, API keys, connection strings, or other secrets.

## Notes

- Run each service in a separate terminal.
- The frontend, backend, database, and AI service must be configured to communicate with one another.
- Use fictional data when demonstrating banking workflows.
