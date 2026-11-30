package com.smart_cafe_ai.payment_service.provider;

public class InvoiceProviderTimeoutException extends InvoiceProviderException {
    public InvoiceProviderTimeoutException(String message) {
        super("PROVIDER_TIMEOUT", message);
    }
}
