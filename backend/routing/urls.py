from django.urls import path
from .views import AnalyzeRoutesView, GeocodeView, HealthView

urlpatterns = [
    path('health/', HealthView.as_view(), name='health'),
    path('geocode/', GeocodeView.as_view(), name='geocode'),
    path('analyze-routes/', AnalyzeRoutesView.as_view(), name='analyze-routes'),
]
