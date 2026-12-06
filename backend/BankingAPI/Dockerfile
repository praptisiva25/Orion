FROM mcr.microsoft.com/dotnet/sdk:10.0 AS restore
WORKDIR /src
COPY BankingAPI.csproj ./
RUN dotnet restore BankingAPI.csproj

FROM restore AS publish
COPY . ./
RUN dotnet publish BankingAPI.csproj -c Release -o /app/publish --no-restore \
    && rm -rf /app/publish/PrivateUploads /app/publish/bin /app/publish/obj \
    && rm -f /app/publish/appsettings.Development.json /app/publish/appsettings.AiService.example.json

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_ENVIRONMENT=Production \
    ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
COPY --from=publish /app/publish ./
USER $APP_UID
STOPSIGNAL SIGTERM
ENTRYPOINT ["dotnet", "BankingAPI.dll"]
