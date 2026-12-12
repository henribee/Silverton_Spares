"""Resource modules. Add orders/shipments/etc. here without changing shared client/auth."""

from wayfair_ingest.resources.catalog import CatalogResource
from wayfair_ingest.resources.inventory import InventoryResource

RESOURCES = {
    "catalog": CatalogResource,
    "inventory": InventoryResource,
}

__all__ = ["RESOURCES", "CatalogResource", "InventoryResource"]
