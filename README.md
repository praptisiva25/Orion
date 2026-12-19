# Orion Bank

Orion Bank is a demonstration digital banking platform with separate customer, officer, and administrator portals, a .NET backend, and a Python-based AI support service.

Customers can explore banking products, submit applications, upload KYC documents, track application progress, and raise support tickets. Officers can manage applications, review KYC documents, and respond to customer issues with AI-assisted support. Administrators manage users, products, and the knowledge base.

> **Disclaimer:** This project is developed for demonstration and learning purposes. All sample banking policies, products, interest rates, fees, and customer information are fictional.

## Project Links

- **Project Demo Video:** [Watch the demo](https://drive.google.com/file/d/1-m5Z2p6agv98cCWCNlQieB4jtFU0UY1i/view?usp=sharing)
- **Project Report:** [Project Report](https://drive.google.com/file/d/1cd1xdw2Nbhl-pvUYRo5_u6vfCHTrFZZB/view?usp=sharing)
- **Live Customer Portal:** [Open Customer Portal](http://orion-backend-alb-75138825.ap-south-1.elb.amazonaws.com/login/customer)
- **Live Officer Portal:** [Open Officer Portal](http://orion-backend-alb-75138825.ap-south-1.elb.amazonaws.com/login/officer)
- **Live Admin Portal:** [Open Admin Portal](http://orion-backend-alb-75138825.ap-south-1.elb.amazonaws.com/login/admin)

## Demo Sign-In Credentials

The following are placeholder credentials for documentation purposes. Replace them with the actual demo account credentials before sharing the live project. Do not use real customer passwords or production credentials here.

| Portal | Email | Password |
|---|---|---|
| Customer | customer.demo@example.com | CustomerDemo@123 |
| Officer | officer.demo@example.com | OfficerDemo@123 |
| Admin | admin.demo@example.com | AdminDemo@123 |

## AWS Deployment

The application is deployed in the AWS Mumbai region (`ap-south-1`) using an Amazon ECS cluster named `orion-cluster`. The cluster currently has three active Fargate services:

| ECS service | Technology | Responsibility |
|---|---|---|
| `orion-frontend-service` | Next.js, React, TypeScript | Customer, officer, and administrator portals |
| `orion-backend-service` | .NET 10, ASP.NET Core | Authentication, banking APIs, applications, KYC, and ticket management |
| `orion-ai-service` | Python, FastAPI | Ticket summaries, suggested responses, sentiment analysis, and next-best-action recommendations |

Other infrastructure and integrations include:

- **Application Load Balancer (ALB):** Receives application traffic and routes requests to the deployed services.
- **Amazon S3:** Object storage for KYC documents and attachments.
- **AWS IAM:** Controls permissions for AWS resources and ECS tasks.
- **AWS Secrets Manager:** Stores sensitive application configuration and credentials.
- **Amazon CloudWatch:** Collects application logs.
- **Groq API:** Provides language-model capabilities used by the AI support service.

**Database:** The current deployment configuration uses Neon PostgreSQL. Amazon RDS is not listed as the configured database in the deployment documentation.

See [DEPLOYMENT-AWS.md](DEPLOYMENT-AWS.md) for deployment configuration and security details.

## Project Structure

- `frontend/` — Next.js and React web application.
- `backend/BankingAPI/` — ASP.NET Core Web API.
- `ai-service/` — FastAPI service for AI-powered support and document retrieval.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Backend | .NET 10, ASP.NET Core, Entity Framework Core |
| Database | PostgreSQL (Neon in the current deployment configuration) |
| AI service | Python, FastAPI, Transformers |
| LLM integration | Groq |
| Embeddings and vector search | Sentence Transformers, FAISS |
| File storage | Amazon S3 |
| Cloud infrastructure | Amazon ECS Fargate, Application Load Balancer, IAM, Secrets Manager, CloudWatch |

## Key Features

### Customer Portal
- Customer registration, login, and profile management.
- Banking product discovery and applications.
- KYC document uploads.
- Application status tracking and notifications.
- Support ticket creation and communication.

### Officer Portal
- Customer and application management.
- KYC document review.
- Loan application review.
- Customer support ticket management.
- AI-assisted ticket summaries and suggested responses.
- Sentiment analysis and next-best-action recommendations.

### Admin Portal
- User and officer management.
- Role-based access management.
- Banking product management.
- Knowledge-base document upload and approval.
- Support and sentiment analytics.

### AI Support Assistant
- Ticket summarisation.
- Suggested response generation.
- Customer-message sentiment analysis.
- Retrieval-augmented, knowledge-grounded next-best-action recommendations.
- Redaction of common sensitive data patterns before external LLM processing.

AI-generated content is advisory and must be reviewed by an authorised officer. The AI service does not make banking, lending, refund, or account decisions.

## Running Locally

Run the frontend, backend, and AI service in separate terminals. Configure the required environment variables and service connections before starting the application.

### 1. Frontend

```bash
cd frontend
npm install
npm run dev
```

### 2. Backend

```bash
cd backend/BankingAPI
dotnet restore
dotnet run
```

### 3. AI Service

Requires Python 3.11 or newer.

**Windows PowerShell:**

```powershell
cd ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
```

Configure distinct values for `INTERNAL_SERVICE_KEY` and `GROQ_API_KEY`, and set a valid `GROQ_MODEL` in the local `.env` file. Configure the same internal service key for the backend. Keep these values private.

Start the AI service from the `ai-service/` directory:

```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Refer to [ai-service/README.md](ai-service/README.md) for detailed setup, configuration, API usage, and testing instructions.

## Important Notes

- Never commit passwords, API keys, database connection strings, or other secrets.
- Do not place private credentials in frontend variables prefixed with `NEXT_PUBLIC_`.
- The backend is responsible for authentication, authorisation, database operations, and communication with the AI service.
- The AI service does not connect directly to the banking database.
- Use fictional customer information when demonstrating banking workflows.
- Verify all product terms and sample financial information against the demonstration data; they are not real banking offers.
