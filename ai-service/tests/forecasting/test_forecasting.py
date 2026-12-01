from __future__ import annotations

from dataclasses import replace
import json

import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.app.api.routes import forecasting as forecasting_route
from src.app.forecasting.config import ForecastingSettings
from src.app.forecasting.exceptions import ForecastingDataUnavailable
from src.app.forecasting.features import make_future_features
from src.app.forecasting.evaluation import compute_metrics
from src.app.forecasting.persistence import artifact_paths
from src.app.forecasting.repository import DemoForecastingRepository
from src.app.forecasting.service import (
    RevenueForecastService,
    clear_forecast_service_cache,
    get_forecast_service,
)


def _write_fixture(base, *, second_branch: bool = False, unit: str = "g"):
    dates = pd.date_range("2025-01-01", periods=90, freq="D")
    branches = [1, 2] if second_branch else [1]
    orders = []
    items = []
    for branch in branches:
        for offset, date in enumerate(dates, start=1):
            order_id = branch * 1000 + offset
            orders.append(
                {
                    "order_id": order_id,
                    "branch_id": branch,
                    "order_time": date.strftime("%Y-%m-%d 10:00:00"),
                    "order_status": "Completed",
                    "payment_status": "Paid",
                    "order_total_vnd": 100.0 if branch == 1 else 1000.0,
                }
            )
            items.append(
                {
                    "order_id": order_id,
                    "branch_id": branch,
                    "product_id": 1,
                    "product_name": "Espresso",
                    "quantity": 1 if branch == 1 else 10,
                    "order_date": date.strftime("%Y-%m-%d"),
                }
            )
    pd.DataFrame(orders).to_csv(base / "orders.csv", index=False)
    pd.DataFrame(items).to_csv(base / "order_items.csv", index=False)
    pd.DataFrame(
        [{
            "product_id": 1,
            "product_name": "Espresso",
            "ingredient_id": 1,
            "ingredient_name": "Coffee beans",
            "quantity_required": 2,
            "unit": unit,
        }]
    ).to_csv(base / "recipes.csv", index=False)
    inventory = [
        {
            "branch_id": branch,
            "ingredient_id": 1,
            "ingredient_name": "Coffee beans",
            "unit": "g",
            "quantity_in_stock": 100,
            "reserved_quantity": 20,
            "reorder_level": 10,
        }
        for branch in branches
    ]
    pd.DataFrame(inventory).to_csv(base / "inventory.csv", index=False)


def _settings() -> ForecastingSettings:
    return ForecastingSettings(
        source_mode="demo",
        data_api_base_url="",
        data_api_key="",
        data_api_timeout_seconds=1.0,
        snapshot_path="/unused",
        timezone="Asia/Ho_Chi_Minh",
        cache_ttl_seconds=60,
        model_version="test-forecast-v1",
        evaluation_initial_days=60,
        evaluation_horizon_days=3,
        evaluation_folds=2,
        evaluation_step_days=15,
    )


@pytest.fixture
def fixture_dir(tmp_path):
    _write_fixture(tmp_path)
    return tmp_path


@pytest.fixture
def fixture_service(fixture_dir):
    settings = _settings()
    snapshot = DemoForecastingRepository(fixture_dir, settings).load_snapshot(branch_id=1)
    return RevenueForecastService(snapshot=snapshot, settings=settings)


def test_revenue_is_branch_scoped_and_future_only(tmp_path):
    _write_fixture(tmp_path, second_branch=True)
    settings = _settings()
    repo = DemoForecastingRepository(tmp_path, settings)
    branch_one = RevenueForecastService(
        snapshot=repo.load_snapshot(branch_id=1), settings=settings
    )
    branch_two = RevenueForecastService(
        snapshot=repo.load_snapshot(branch_id=2), settings=settings
    )
    first = branch_one.forecast("2025-04-01", 1)
    second = branch_two.forecast("2025-04-01", 1)
    assert first["branch_id"] == 1
    assert second["branch_id"] == 2
    assert first["forecast"][0]["predicted_revenue_vnd"] < second["forecast"][0]["predicted_revenue_vnd"]
    with pytest.raises(ValueError, match="sau data_cutoff_date"):
        branch_one.forecast("2025-03-31", 1)


def test_inventory_uses_variant_recipe_and_available_stock(fixture_service):
    result = fixture_service.forecast_inventory("2025-04-01")
    ingredient = result["ingredients"][0]
    assert ingredient["status"] == "ok"
    assert ingredient["available_stock"] == 80
    assert ingredient["forecast_usage"] == 2
    assert ingredient["recommended_purchase"] == 0
    assert ingredient["method"] == "heuristic_reorder_level"
    assert ingredient["reason"] == "missing_lead_time"
    assert ingredient["lead_time_days"] is None


def test_inventory_uses_rop_when_lead_time_and_history_are_available(fixture_service):
    settings = replace(
        fixture_service.settings,
        inventory_default_lead_time_days=4,
    )
    service = RevenueForecastService(snapshot=fixture_service.snapshot, settings=settings)
    ingredient = service.forecast_inventory("2025-04-01")["ingredients"][0]

    assert ingredient["method"] == "rop_safety_stock"
    assert ingredient["daily_demand_mean"] == 2
    assert ingredient["daily_demand_std"] == 0
    assert ingredient["lead_time_days"] == 4
    assert ingredient["safety_stock"] == 0
    assert ingredient["reorder_point"] == 8
    assert ingredient["days_of_cover"] == 40
    assert ingredient["reorder_alert"] is False


def test_inventory_horizon_keeps_old_fields_and_uses_daily_mean(fixture_service):
    result = fixture_service.forecast_inventory("2025-04-01", days=3)
    ingredient = result["ingredients"][0]

    assert result["coverage_horizon_days"] == 3
    assert ingredient["forecast_usage"] == 6
    assert ingredient["daily_demand_mean"] == 2
    for field in ("available_stock", "reorder_level", "forecast_usage", "recommended_purchase"):
        assert field in ingredient


def test_inventory_zero_daily_demand_has_null_days_of_cover(fixture_service, monkeypatch):
    def zero_product_forecast(target_date, *, _items=None):
        return {
            "fallback_reason": None,
            "products": [{
                "product_id": 1,
                "variant_id": 1,
                "product_name": "Espresso",
                "predicted_quantity": 0.0,
            }],
        }

    settings = replace(
        fixture_service.settings,
        inventory_default_lead_time_days=4,
    )
    service = RevenueForecastService(snapshot=fixture_service.snapshot, settings=settings)
    monkeypatch.setattr(service, "forecast_products", zero_product_forecast)
    ingredient = service.forecast_inventory("2025-04-01")["ingredients"][0]

    assert ingredient["daily_demand_mean"] == 0
    assert ingredient["days_of_cover"] is None
    assert ingredient["safety_stock"] == 0


def test_inventory_history_is_sample_std_over_latest_56_days(tmp_path):
    _write_fixture(tmp_path)
    items = pd.read_csv(tmp_path / "order_items.csv")
    quantities = [1 + (offset % 5) for offset in range(len(items))]
    items["quantity"] = quantities
    items.to_csv(tmp_path / "order_items.csv", index=False)
    settings = _settings()
    service = RevenueForecastService(
        snapshot=DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1),
        settings=settings,
    )

    history = service._ingredient_usage_history(service._demand_rows(), 1, "g")
    expected_values = [2 * quantities[offset] for offset in range(34, 90)]
    expected = pd.Series(expected_values, dtype=float).std(ddof=1)

    assert len(history) == 56
    assert history.std(ddof=1) == pytest.approx(expected)
    assert history.std(ddof=1) != pytest.approx(pd.Series(expected_values).std(ddof=0))


def test_revenue_refund_and_demand_consumption_are_separate(tmp_path):
    _write_fixture(tmp_path)
    orders = pd.read_csv(tmp_path / "orders.csv")
    orders["refunded_amount_vnd"] = 0
    orders.loc[0, "payment_status"] = "Partially_Refunded"
    orders.loc[0, "refunded_amount_vnd"] = 25
    orders.loc[1, "payment_status"] = "Refunded"
    orders.loc[2, "order_status"] = "Cancelled"
    orders.to_csv(tmp_path / "orders.csv", index=False)
    settings = _settings()
    snapshot = DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1)
    service = RevenueForecastService(snapshot=snapshot, settings=settings)
    assert service.history.iloc[0] == 75
    assert service.history.iloc[1] == 0
    assert service.quality["revenue_excluded_status_counts"]["Cancelled"] == 1
    assert len(service._demand_rows()) == 89


def test_missing_calendar_day_is_zero_only_with_complete_snapshot(tmp_path):
    _write_fixture(tmp_path)
    orders = pd.read_csv(tmp_path / "orders.csv")
    items = pd.read_csv(tmp_path / "order_items.csv")
    missing_order = orders.iloc[20]["order_id"]
    orders = orders[orders["order_id"] != missing_order]
    items = items[items["order_id"] != missing_order]
    orders.to_csv(tmp_path / "orders.csv", index=False)
    items.to_csv(tmp_path / "order_items.csv", index=False)
    settings = _settings()
    service = RevenueForecastService(
        snapshot=DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1),
        settings=settings,
    )
    assert service.history.iloc[20] == 0
    assert service.quality["revenue_filled_zero_days"] == 1


def test_gap_after_cutoff_is_recursively_warmed_up(fixture_service):
    result = fixture_service.forecast("2025-04-03", 1)
    assert [row["date"] for row in result["forecast"]] == [pd.Timestamp("2025-04-03").date()]
    assert result["metadata"]["forecast_origin"] == pd.Timestamp("2025-04-01").date()


def test_unit_mismatch_is_not_silently_zeroed(tmp_path):
    _write_fixture(tmp_path, unit="ml")
    settings = _settings()
    snapshot = DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1)
    service = RevenueForecastService(snapshot=snapshot, settings=settings)
    ingredient = service.forecast_inventory("2025-04-01")["ingredients"][0]
    assert ingredient["status"] == "insufficient_data"
    assert ingredient["forecast_usage"] is None
    assert ingredient["recommended_purchase"] is None
    assert "unit mismatch" in " ".join(ingredient["missing_data"])


def test_missing_recipe_is_reported(tmp_path):
    _write_fixture(tmp_path)
    pd.DataFrame(
        [{
            "product_id": 99,
            "product_name": "Unknown",
            "ingredient_id": 1,
            "ingredient_name": "Coffee beans",
            "quantity_required": 2,
            "unit": "g",
        }]
    ).to_csv(tmp_path / "recipes.csv", index=False)
    settings = _settings()
    service = RevenueForecastService(
        snapshot=DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1),
        settings=settings,
    )
    result = service.forecast_inventory("2025-04-01")
    assert "variant_id=1 không có recipe" in result["missing_data"]


def test_http_contract_for_all_endpoints(fixture_service, monkeypatch):
    app = FastAPI()
    app.include_router(forecasting_route.router)
    monkeypatch.setattr(forecasting_route, "get_forecast_service", lambda **kwargs: fixture_service)
    client = TestClient(app)

    revenue = client.post(
        "/api/forecasting",
        json={"start_date": "2025-04-01", "days": 1, "branch_id": 1},
    )
    revenue_multi_day = client.post(
        "/api/forecasting",
        json={"start_date": "2025-04-01", "days": 2, "branch_id": 1},
    )
    products = client.post(
        "/api/forecasting/products",
        json={"target_date": "2025-04-01", "branch_id": 1},
    )
    inventory = client.post(
        "/api/forecasting/inventory",
        json={"target_date": "2025-04-01", "branch_id": 1},
    )
    assert revenue.status_code == 200
    assert revenue_multi_day.status_code == 422
    assert products.status_code == 200
    assert inventory.status_code == 200
    assert revenue.json()["metadata"]["branch_id"] == 1
    assert products.json()["products"][0]["variant_id"] == 1
    assert inventory.json()["ingredients"][0]["status"] == "ok"


def test_features_do_not_include_target_in_rolling_window():
    history = pd.Series(
        range(1, 40),
        index=pd.date_range("2025-01-01", periods=39, freq="D"),
        dtype=float,
    )
    target = pd.Timestamp("2025-02-09")
    row = make_future_features(target, history).iloc[0]
    assert row["lag_1"] == history.iloc[-1]
    assert row["rolling_mean_7"] == history.iloc[-7:].mean()
    assert row["rolling_mean_28"] == history.iloc[-28:].mean()


def test_live_failure_does_not_fallback_to_demo(monkeypatch):
    monkeypatch.setenv("FORECASTING_SOURCE_MODE", "live")
    monkeypatch.delenv("FORECASTING_DATA_API_BASE_URL", raising=False)
    monkeypatch.delenv("DATA_API_BASE_URL", raising=False)
    clear_forecast_service_cache()
    with pytest.raises(ForecastingDataUnavailable):
        get_forecast_service(branch_id=1)
    clear_forecast_service_cache()


def test_http_live_failure_is_503_not_demo(monkeypatch):
    app = FastAPI()
    app.include_router(forecasting_route.router)
    monkeypatch.setattr(
        forecasting_route,
        "get_forecast_service",
        lambda **kwargs: (_ for _ in ()).throw(
            ForecastingDataUnavailable("upstream unavailable")
        ),
    )
    response = TestClient(app).post(
        "/api/forecasting",
        json={"start_date": "2025-04-01", "days": 1, "branch_id": 1},
    )
    assert response.status_code == 503
    assert "upstream unavailable" not in response.text


def test_cache_refresh_rebuilds_when_forced(tmp_path, monkeypatch):
    _write_fixture(tmp_path)
    monkeypatch.setenv("FORECASTING_SOURCE_MODE", "demo")
    monkeypatch.setattr(
        "src.app.forecasting.service.DEMO_DATA_DIR",
        tmp_path,
    )
    monkeypatch.setenv("FORECASTING_EVALUATION_INITIAL_DAYS", "60")
    monkeypatch.setenv("FORECASTING_EVALUATION_HORIZON_DAYS", "3")
    monkeypatch.setenv("FORECASTING_EVALUATION_FOLDS", "2")
    monkeypatch.setenv("FORECASTING_EVALUATION_STEP_DAYS", "15")
    clear_forecast_service_cache()
    first = get_forecast_service(branch_id=1)
    cached = get_forecast_service(branch_id=1)
    assert cached is first
    orders = pd.read_csv(tmp_path / "orders.csv")
    orders.loc[0, "order_total_vnd"] = 999
    orders.to_csv(tmp_path / "orders.csv", index=False)
    refreshed = get_forecast_service(branch_id=1, force_refresh=True)
    assert refreshed is not first
    assert refreshed.data_version != first.data_version
    clear_forecast_service_cache()


def test_forecasting_artifact_is_saved_with_metadata_and_reused(tmp_path):
    _write_fixture(tmp_path)
    artifact_dir = tmp_path / "artifacts"
    settings = replace(_settings(), artifact_dir=str(artifact_dir))
    snapshot = DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1)

    trained = RevenueForecastService(
        snapshot=snapshot,
        settings=settings,
        force_retrain=True,
    )
    joblib_path, metadata_path = artifact_paths(
        artifact_dir,
        source_mode="demo",
        branch_id=1,
    )
    assert trained.artifact_loaded is False
    assert joblib_path.exists()
    assert metadata_path.exists()

    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    assert metadata["target"] == "daily_revenue_vnd"
    assert metadata["data_version"] == snapshot.version
    assert metadata["feature_schema"] == [
        "day_of_week",
        "day_of_month",
        "month",
        "day_of_year",
        "is_weekend",
        "lag_1",
        "lag_7",
        "lag_14",
        "rolling_mean_7",
        "rolling_mean_28",
    ]
    assert "validation" in metadata["evaluation"]
    assert "test" in metadata["evaluation"]

    reused = RevenueForecastService(snapshot=snapshot, settings=settings)
    assert reused.artifact_loaded is True
    assert reused.artifact_path == joblib_path
    assert reused.model_name == trained.model_name
    assert reused.evaluation["test"] == trained.evaluation["test"]


def test_incompatible_artifact_is_not_served(tmp_path):
    _write_fixture(tmp_path)
    artifact_dir = tmp_path / "artifacts"
    settings = replace(_settings(), artifact_dir=str(artifact_dir))
    snapshot = DemoForecastingRepository(tmp_path, settings).load_snapshot(branch_id=1)
    RevenueForecastService(snapshot=snapshot, settings=settings, force_retrain=True)

    joblib_path, _ = artifact_paths(
        artifact_dir,
        source_mode="demo",
        branch_id=1,
    )
    joblib_path.write_bytes(b"corrupt artifact")
    recovered = RevenueForecastService(snapshot=snapshot, settings=settings)
    assert recovered.artifact_loaded is False

    changed_snapshot = replace(snapshot, version="different-snapshot-version")
    rebuilt = RevenueForecastService(snapshot=changed_snapshot, settings=settings)
    assert rebuilt.artifact_loaded is False
    assert rebuilt.data_version == "different-snapshot-version"


def test_wape_is_none_when_actuals_sum_to_zero():
    metrics = compute_metrics(pd.Series([0.0, 0.0]), [0.0, 2.0])
    assert metrics["mae"] == 1.0
    assert metrics["rmse"] == pytest.approx(2**0.5)
    assert metrics["wape"] is None
