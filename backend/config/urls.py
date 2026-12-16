from django.contrib import admin
from django.urls import path, include
from django.http import JsonResponse

def health_check(request):
    return JsonResponse({
        "status": "ok",
        "service": "Spotter Weather-Aware Truck Routing API",
        "endpoints": {
            "analyze_routes": "POST /api/analyze-routes/",
            "geocode": "GET /api/geocode/?q=Chicago",
            "health": "GET /api/health/"
        }
    })

urlpatterns = [
    path('', health_check),
    path('admin/', admin.site.urls),
    path('api/', include('routing.urls')),
]
